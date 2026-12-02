// «Әдеби квиз» — server side (called from api/v2 routes quiz/* and admin/quiz/*).
//
// Firestore (written only here, through the Admin SDK):
//   quiz_works/{workId}         public card of a work (written on bank import)
//   quiz_banks/{workId}         questions, answer key, rubric, reference answers,
//                               approved excerpt of the work — server-only
//   quiz_runs/{runId}           one testing session (open / closed) of a work
//   quiz_attempts/{attemptId}   guest attempt: name, class and shanyrak at start,
//                               server dates, answers, scores, grading state
//   quiz_name_locks/{key}       attempts per run + class + name (duplicate check)
//   quiz_boards/{runId}         public rankings (the only quiz collection the
//                               browser may read; contains public names only)
//
// Participants have no account. Starting an attempt returns a random session token
// that only its browser keeps; the server stores its SHA-256 hash. Every read or
// write of an attempt needs that token, so knowing someone's name and class is not
// enough to see their answers.
import crypto from 'node:crypto';
import { db } from '../admin.js';
import { fail, str, bool, int, id as idParam } from '../http.js';
import { audit } from '../audit.js';
import { rateLimit } from '../rateLimit.js';
import { getSchool } from '../settings.js';
import { graderConfig, gradeOpenAnswers } from './quizGrader.js';
import {
  DEFAULT_WORKS, QUIZ_DURATION_SEC, FINAL_STATUSES, OPEN_MAX_POINTS, OPEN_LEVEL_POINTS, QUIZ_MAX_SCORE, MCQ_POINTS,
  validateBank, publicQuestions, referencesComplete, sanitizeAnswerPatch, scoreMcq, looksLikeInstruction,
  validName, cleanName, nameKey, quizPublicName, maxScoreOf, percentOf, isWorkId, isRunId,
  countsInRanking, boardEntry, upsertBoard, buildBoard, openBand,
} from '../../../src/lib/quiz.js';

const coll = (name) => db().collection(name);
const nowIso = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const randomId = (bytes = 12) => crypto.randomBytes(bytes).toString('base64url');
const MAX_AUTO_TRIES = 3;
const LEASE_MS = 50000;
const SOURCE_TEXT_MAX = 120000;

// ---------- helpers ----------
function ipKey(req) {
  const raw = String(req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  return sha256(`${process.env.QUIZ_IP_SALT || 'nis-kitap-quiz'}:${raw}`).slice(0, 24);
}

function tokenOf(req) {
  const h = req?.headers || {};
  const t = String(h['x-quiz-token'] || h['X-Quiz-Token'] || '').trim();
  return /^[A-Za-z0-9_-]{20,100}$/.test(t) ? t : '';
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function assertToken(attempt, req) {
  const token = tokenOf(req);
  // The same answer for a missing attempt and a wrong token: nothing leaks.
  if (!attempt || !token || !safeEqualHex(attempt.tokenHash, sha256(token))) fail(404, 'attempt_not_found');
}

async function readBank(workId, tx) {
  const ref = coll('quiz_banks').doc(workId);
  const snap = tx ? await tx.get(ref) : await ref.get();
  return snap.exists ? snap.data() : null;
}

function isExpired(attempt, nowMs = Date.now()) {
  return nowMs >= Date.parse(attempt.expiresAt);
}

// Finalization fields for an attempt (answers are not changed here).
function finalizeFields(attempt, bank, { by, nowMs }) {
  const submittedMs = Math.min(nowMs, Date.parse(attempt.expiresAt));
  const mcq = scoreMcq(bank.questions, attempt.answers || {});
  const waiting = bank.questions.some((q) => q.type === 'open') && !bank.referencesApproved;
  return {
    status: waiting ? 'submitted' : 'grading',
    submittedAt: new Date(submittedMs).toISOString(),
    finalizedAt: new Date(nowMs).toISOString(),
    finalizedBy: by,
    durationSec: Math.max(0, Math.min(QUIZ_DURATION_SEC, Math.round((submittedMs - Date.parse(attempt.startedAt)) / 1000))),
    mcqScore: mcq.score,
    mcqResults: mcq.perQuestion,
    bankVersion: bank.version || 1,
    grading: {
      ...(attempt.grading || {}),
      status: waiting ? 'waiting_references' : 'queued',
      tries: 0,
      nextTryAt: null,
      leaseId: null,
      lockUntil: null,
    },
  };
}

// ---------- works and runs ----------
async function loadRuns() {
  const snap = await coll('quiz_runs').get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function publicRun(run) {
  if (!run) return null;
  return {
    id: run.id, workId: run.workId, title: run.title || '', status: run.status, academicYear: run.academicYear,
    openedAt: run.openedAt || null, closedAt: run.closedAt || null, revealAnswers: run.revealAnswers || 'after_close',
  };
}

// The run shown on a work card: the open one, otherwise the most recent.
function currentRun(runs, workId) {
  const list = runs.filter((r) => r.workId === workId && r.status !== 'draft');
  return list.find((r) => r.status === 'open')
    || list.sort((a, b) => String(b.openedAt || b.createdAt).localeCompare(String(a.openedAt || a.createdAt)))[0]
    || null;
}

async function loadWorks() {
  const snap = await coll('quiz_works').get();
  const stored = new Map(snap.docs.map((d) => [d.id, d.data()]));
  const ids = [...new Set([...DEFAULT_WORKS.map((w) => w.id), ...stored.keys()])];
  return ids.map((id) => {
    const def = DEFAULT_WORKS.find((w) => w.id === id) || {};
    const s = stored.get(id) || {};
    return { ...def, ...s, id, ready: s.ready === true, hidden: s.hidden === true };
  }).filter((w) => !w.hidden);
}

export async function publicWorks() {
  sweepSoon();
  const [works, runs] = await Promise.all([loadWorks(), loadRuns()]);
  return {
    serverNow: nowIso(),
    works: works.map((w) => ({
      id: w.id, title: w.title, author: w.author, language: w.language, description: w.description || '',
      coverUrl: w.coverUrl || '', durationSec: w.durationSec, mcqCount: w.mcqCount, openCount: w.openCount,
      // Derived from the counts: the stored card may come from an import made on an older scale.
      maxScore: (w.mcqCount || 0) * MCQ_POINTS + (w.openCount || 0) * OPEN_MAX_POINTS * OPEN_LEVEL_POINTS, ready: w.ready,
      run: publicRun(currentRun(runs, w.id)),
      runs: runs.filter((r) => r.workId === w.id && r.status !== 'draft')
        .sort((a, b) => String(b.openedAt || '').localeCompare(String(a.openedAt || ''))).map(publicRun),
    })),
  };
}

// ---------- start ----------
async function resolveClass(classId) {
  const school = await getSchool();
  const snap = await coll('class_map').doc(classId).get();
  const c = snap.exists ? snap.data() : null;
  if (!c || c.active === false || c.academicYear !== school.currentAcademicYear) fail(400, 'unknown_class');
  if (!c.shanyrakId) fail(409, 'class_without_shanyrak', { className: c.className });
  const sh = await coll('shanyraks').doc(c.shanyrakId).get();
  if (!sh.exists || sh.data().active === false) fail(409, 'class_without_shanyrak', { className: c.className });
  return { school, classId, className: c.className, shanyrakId: c.shanyrakId, shanyrakName: sh.data().name || c.shanyrakName || '' };
}

export async function startAttempt(body, req) {
  const runId = String(body.runId || '');
  if (!isRunId(runId)) fail(400, 'bad_id', { field: 'runId' });
  const firstName = cleanName(str(body.firstName, { max: 60, required: true, field: 'firstName' }));
  const lastName = cleanName(str(body.lastName, { max: 60, required: true, field: 'lastName' }));
  if (!validName(firstName)) fail(400, 'bad_name', { field: 'firstName' });
  if (!validName(lastName)) fail(400, 'bad_name', { field: 'lastName' });
  const classId = idParam(body.classId, 'classId');
  const key = nameKey(firstName, lastName);
  // A whole class may start from one school IP at once: the IP limit is generous,
  // the per-name limit stops repeated attempts under the same name.
  await rateLimit(`quiz_start_ip_${ipKey(req)}`, { limit: 150, windowSec: 600 });
  await rateLimit(`quiz_start_name_${sha256(`${runId}:${classId}:${key}`).slice(0, 24)}`, { limit: 6, windowSec: 3600 });

  const runSnap = await coll('quiz_runs').doc(runId).get();
  const run = runSnap.exists ? { id: runSnap.id, ...runSnap.data() } : null;
  if (!run || run.status !== 'open') fail(409, 'run_not_open');
  const bank = await readBank(run.workId);
  if (!bank) fail(409, 'quiz_not_ready');
  const cls = await resolveClass(classId);
  if (run.academicYear && run.academicYear !== cls.school.currentAcademicYear) fail(409, 'run_not_open');

  const lockRef = coll('quiz_name_locks').doc(sha256(`${runId}:${classId}:${key}`).slice(0, 40));
  const attemptId = `qa_${randomId(12)}`;
  const token = randomId(32);
  const now = Date.now();
  const attempt = {
    id: attemptId,
    runId,
    workId: run.workId,
    academicYear: cls.school.currentAcademicYear,
    firstName,
    lastName,
    publicName: quizPublicName(firstName, lastName),
    nameKey: key,
    classId,
    className: cls.className,
    shanyrakId: cls.shanyrakId,
    shanyrakName: cls.shanyrakName,
    publicId: `p_${randomId(8)}`,
    tokenHash: sha256(token),
    ipKey: ipKey(req),
    status: 'in_progress',
    startedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + QUIZ_DURATION_SEC * 1000).toISOString(),
    answers: {},
    answersRevision: 0,
    lastClientSeq: 0,
    answersUpdatedAt: null,
    questionIds: bank.questions.map((q) => q.id),
    maxScore: maxScoreOf(bank.questions),
    bankVersion: bank.version || 1,
    excluded: false,
    duplicateReview: null,
    retakeGranted: false,
    grading: { status: 'not_started', tries: 0 },
    open: {},
    manualLog: [],
  };
  await db().runTransaction(async (tx) => {
    const lock = await tx.get(lockRef);
    const ids = lock.exists ? lock.data().attemptIds || [] : [];
    const others = ids.length ? await Promise.all(ids.map((x) => tx.get(coll('quiz_attempts').doc(x)))) : [];
    const active = others.filter((s) => s.exists && s.data().excluded !== true);
    if (active.length) {
      // Same name and class already took part. It may be a namesake: the participant
      // confirms, the attempt is kept apart from the ranking until a teacher checks it.
      if (!bool(body.confirmNamesake)) fail(409, 'possible_duplicate');
      attempt.duplicateReview = 'pending';
    }
    tx.set(lockRef, { runId, classId, nameKey: key, attemptIds: [...ids, attemptId].slice(-20), updatedAt: nowIso() });
    tx.set(coll('quiz_attempts').doc(attemptId), attempt);
  });
  return { token, ...attemptView(attempt, bank, run, null) };
}

// ---------- participant view ----------
function attemptView(a, bank, run, board) {
  const final = FINAL_STATUSES.includes(a.status);
  const revealed = final && run?.status === 'closed' && (run.revealAnswers || 'after_close') === 'after_close';
  const entry = board?.students?.find((s) => s.pid === a.publicId) || null;
  const openAvailable = ['graded', 'needs_review'].includes(a.status);
  const openScore = openAvailable ? a.openScore : null;
  const view = {
    attemptId: a.id,
    runId: a.runId,
    workId: a.workId,
    status: a.status,
    firstName: a.firstName,
    lastName: a.lastName,
    publicName: a.publicName,
    publicId: a.publicId,
    className: a.className,
    shanyrakName: a.shanyrakName,
    startedAt: a.startedAt,
    expiresAt: a.expiresAt,
    submittedAt: a.submittedAt || null,
    finalizedBy: a.finalizedBy || null,
    serverNow: nowIso(),
    durationSec: QUIZ_DURATION_SEC,
    answers: a.answers || {},
    answersRevision: a.answersRevision || 0,
    lastClientSeq: a.lastClientSeq || 0,
    questions: bank ? publicQuestions(bank.questions) : [],
    maxScore: a.maxScore || QUIZ_MAX_SCORE,
    excluded: a.excluded === true,
    retakeAllowed: a.retakeGranted === true,
    duplicatePending: a.duplicateReview === 'pending',
    run: publicRun(run),
  };
  if (!final) return view;
  const total = openScore === null ? null : a.mcqScore + openScore;
  Object.assign(view, {
    timeSpentSec: a.durationSec ?? null,
    mcqScore: a.mcqScore,
    mcqMax: bank ? bank.questions.filter((q) => q.type === 'mcq').length * MCQ_POINTS : 5,
    openScore,
    openMax: bank ? bank.questions.filter((q) => q.type === 'open').length * OPEN_MAX_POINTS * OPEN_LEVEL_POINTS : 5,
    totalScore: total,
    percent: total === null ? null : percentOf(total, a.maxScore || QUIZ_MAX_SCORE),
    provisional: a.status !== 'graded',
    gradingStatus: a.grading?.status || null,
    openBand: openScore === null || !bank ? null : openBand(openScore / OPEN_LEVEL_POINTS, bank.rubric?.openBands),
    open: openAvailable ? Object.fromEntries(Object.entries(a.open || {}).map(([qid, r]) => [qid, {
      score: r.score, feedback: r.feedback || '', needsReview: r.needsReview === true, manual: r.source === 'manual',
    }])) : {},
    rank: entry ? entry.rank : null,
    participants: board?.totals?.participants || 0,
  });
  if (revealed && bank) {
    view.reveal = {
      mcq: Object.fromEntries(bank.questions.filter((q) => q.type === 'mcq').map((q) => [q.id, q.correct])),
      references: bank.referencesApproved
        ? Object.fromEntries(bank.questions.filter((q) => q.type === 'open').map((q) => [q.id, q.reference]))
        : {},
    };
  }
  return view;
}

async function loadAttempt(attemptId, tx) {
  if (!/^qa_[A-Za-z0-9_-]{8,40}$/.test(String(attemptId || ''))) fail(404, 'attempt_not_found');
  const ref = coll('quiz_attempts').doc(attemptId);
  const snap = tx ? await tx.get(ref) : await ref.get();
  return snap.exists ? { ref, data: snap.data() } : { ref, data: null };
}

// Moves an expired attempt to «submitted/grading» with the answers the server
// accepted before the deadline. Safe to call any number of times.
async function finalizeIfExpired(attemptId) {
  return db().runTransaction(async (tx) => {
    const { ref, data } = await loadAttempt(attemptId, tx);
    if (!data || data.status !== 'in_progress' || !isExpired(data)) return false;
    const bank = await readBank(data.workId, tx);
    if (!bank) return false;
    tx.update(ref, finalizeFields(data, bank, { by: 'timeout', nowMs: Date.now() }));
    return true;
  });
}

export async function getAttempt(query, req) {
  const attemptId = String(query.attemptId || query.id || '');
  let { data } = await loadAttempt(attemptId);
  assertToken(data, req);
  if (data.status === 'in_progress' && isExpired(data)) {
    await finalizeIfExpired(attemptId);
    ({ data } = await loadAttempt(attemptId));
  }
  const [bank, runSnap, boardSnap] = await Promise.all([
    readBank(data.workId),
    coll('quiz_runs').doc(data.runId).get(),
    FINAL_STATUSES.includes(data.status) ? coll('quiz_boards').doc(data.runId).get() : Promise.resolve(null),
  ]);
  return attemptView(data, bank, runSnap.exists ? { id: runSnap.id, ...runSnap.data() } : null, boardSnap?.exists ? boardSnap.data() : null);
}

// ---------- autosave and submit ----------
export async function saveAnswers(body, req) {
  const attemptId = String(body.attemptId || '');
  const seq = int(body.clientSeq ?? 0, { min: 0, max: 1e9, field: 'clientSeq' });
  await rateLimit(`quiz_save_${sha256(attemptId).slice(0, 24)}`, { limit: 120, windowSec: 60 });
  const result = await db().runTransaction(async (tx) => {
    const { ref, data } = await loadAttempt(attemptId, tx);
    assertToken(data, req);
    if (data.status !== 'in_progress') return { closed: true, data };
    const bank = await readBank(data.workId, tx);
    if (!bank) fail(409, 'quiz_not_ready');
    const nowMs = Date.now();
    if (isExpired(data, nowMs)) {
      // Late change: not accepted. The attempt is closed with what was saved before.
      const fields = finalizeFields(data, bank, { by: 'timeout', nowMs });
      tx.update(ref, fields);
      return { closed: true, data: { ...data, ...fields } };
    }
    // Requests may arrive out of order: an older autosave never overwrites a newer one.
    if (seq <= (data.lastClientSeq || 0)) return { stale: true, data };
    const { answers, error } = sanitizeAnswerPatch(bank.questions, body.answers);
    if (error) fail(400, error);
    const merged = { ...(data.answers || {}), ...answers };
    const update = {
      answers: merged,
      answersRevision: (data.answersRevision || 0) + 1,
      lastClientSeq: seq,
      answersUpdatedAt: new Date(nowMs).toISOString(),
    };
    tx.update(ref, update);
    return { data: { ...data, ...update } };
  });
  if (result.closed) fail(409, 'attempt_closed', { attemptStatus: result.data.status });
  return {
    saved: !result.stale,
    answersRevision: result.data.answersRevision,
    lastClientSeq: result.data.lastClientSeq,
    savedAt: result.data.answersUpdatedAt,
    serverNow: nowIso(),
    expiresAt: result.data.expiresAt,
  };
}

export async function submitAttempt(body, req) {
  const attemptId = String(body.attemptId || '');
  const seq = body.clientSeq === undefined ? null : int(body.clientSeq, { min: 0, max: 1e9, field: 'clientSeq' });
  await db().runTransaction(async (tx) => {
    const { ref, data } = await loadAttempt(attemptId, tx);
    assertToken(data, req);
    // Double click, a repeated request or a submit after the timeout: no change.
    if (data.status !== 'in_progress') return;
    const bank = await readBank(data.workId, tx);
    if (!bank) fail(409, 'quiz_not_ready');
    const nowMs = Date.now();
    let answers = data.answers || {};
    let by = 'timeout';
    if (!isExpired(data, nowMs)) {
      by = 'student';
      if (body.answers && seq !== null && seq > (data.lastClientSeq || 0)) {
        const patch = sanitizeAnswerPatch(bank.questions, body.answers);
        if (patch.error) fail(400, patch.error);
        answers = { ...answers, ...patch.answers };
      }
    }
    const withAnswers = { ...data, answers };
    tx.update(ref, {
      answers,
      ...(by === 'student' && seq !== null && seq > (data.lastClientSeq || 0) ? { lastClientSeq: seq, answersRevision: (data.answersRevision || 0) + 1, answersUpdatedAt: new Date(nowMs).toISOString() } : {}),
      ...finalizeFields(withAnswers, bank, { by, nowMs }),
    });
  });
  return getAttempt({ attemptId }, req);
}

// The result page asks for the check of its own attempt (the server decides
// whether a check is due, runs at most one at a time and never twice).
export async function requestGrading(body, req) {
  const attemptId = String(body.attemptId || '');
  const { data } = await loadAttempt(attemptId);
  assertToken(data, req);
  if (data.status === 'in_progress' && isExpired(data)) await finalizeIfExpired(attemptId);
  const outcome = await gradeAttempt(attemptId);
  return { outcome: outcome.state, ...(await getAttempt({ attemptId }, req)) };
}

// ---------- grading ----------
function boardRef(runId) {
  return coll('quiz_boards').doc(runId);
}

// Writes the new board inside a transaction (the board was read before any write).
function writeBoard(tx, runId, workId, prevBoard, attempt) {
  const entry = countsInRanking(attempt) ? boardEntry(attempt) : null;
  const inBoard = (prevBoard?.students || []).some((s) => s.pid === attempt.publicId);
  if (!entry && !inBoard) return;
  const next = upsertBoard(prevBoard, attempt.publicId, entry, { maxScore: attempt.maxScore || QUIZ_MAX_SCORE });
  tx.set(boardRef(runId), {
    runId, workId, ...next, updatedAt: nowIso(), version: (prevBoard?.version || 0) + 1,
  });
}

function openTotals(bank, open) {
  const openQs = bank.questions.filter((q) => q.type === 'open');
  const complete = openQs.every((q) => Number.isInteger(open[q.id]?.score));
  const score = openQs.reduce((s, q) => s + (Number(open[q.id]?.score) || 0), 0) * OPEN_LEVEL_POINTS;
  const review = openQs.some((q) => open[q.id]?.needsReview === true);
  return { complete, score, review };
}

/**
 * Checks the open answers of one attempt. Idempotent: a lease stops parallel
 * runs, a finished attempt is never checked again (unless an administrator asks
 * with force), and the board is rebuilt from the attempt, so nothing is counted twice.
 */
export async function gradeAttempt(attemptId, { force = false, actor = null } = {}) {
  const config = graderConfig();
  const leaseId = randomId(9);
  // 1. Lease.
  const lease = await db().runTransaction(async (tx) => {
    const { ref, data } = await loadAttempt(attemptId, tx);
    if (!data) return { state: 'missing' };
    const bank = await readBank(data.workId, tx);
    if (!bank) return { state: 'no_bank' };
    const nowMs = Date.now();
    const g = data.grading || {};
    if (data.status === 'submitted' && g.status === 'waiting_references') {
      if (!bank.referencesApproved) return { state: 'waiting_references' };
      tx.update(ref, { status: 'grading', 'grading.status': 'queued', 'grading.tries': 0 });
      data.status = 'grading';
    }
    const allowed = force ? ['grading', 'grading_error', 'needs_review'] : ['grading'];
    if (!allowed.includes(data.status)) return { state: data.status };
    if (g.lockUntil && Date.parse(g.lockUntil) > nowMs) return { state: 'busy' };
    if (!force && g.nextTryAt && Date.parse(g.nextTryAt) > nowMs) return { state: 'scheduled' };
    if (!force && (g.tries || 0) >= MAX_AUTO_TRIES) {
      tx.update(ref, { status: 'grading_error', 'grading.status': 'failed' });
      return { state: 'grading_error' };
    }
    tx.update(ref, {
      status: 'grading',
      'grading.status': 'running',
      'grading.leaseId': leaseId,
      'grading.lockUntil': new Date(nowMs + LEASE_MS).toISOString(),
      'grading.tries': force ? 1 : (g.tries || 0) + 1,
      'grading.startedAt': new Date(nowMs).toISOString(),
    });
    return { state: 'leased', data, bank };
  });
  if (lease.state !== 'leased') return lease;
  const { data, bank } = lease;

  // 2. What to send: non-empty answers without a teacher's manual score.
  const openQs = bank.questions.filter((q) => q.type === 'open');
  const results = {};
  const toCheck = [];
  for (const q of openQs) {
    const manual = data.open?.[q.id]?.source === 'manual' ? data.open[q.id] : null;
    const answer = String(data.answers?.[q.id] || '').trim();
    if (manual) results[q.id] = manual;
    else if (!answer) results[q.id] = { score: 0, feedback: 'Жауап берілмеген.', needsReview: false, reviewReason: null, source: 'empty' };
    else toCheck.push({ question: q, answer });
  }

  let outcome = { ok: true, items: {}, model: config?.model || null };
  if (toCheck.length) {
    try {
      await rateLimit('quiz_grading_global', { limit: Number(process.env.QUIZ_GEMINI_PER_MINUTE) || 30, windowSec: 60 });
      outcome = await gradeOpenAnswers({ config, work: bank.work, rubric: bank.rubric, items: toCheck, sourceText: bank.sourceText || '' });
    } catch (err) {
      outcome = { ok: false, error: err?.code === 'rate_limited' ? 'queue_full' : 'unexpected', retryAfter: err?.extra?.retryAfter };
    }
  }

  // 3. Save the outcome (only if this run still holds the lease).
  return db().runTransaction(async (tx) => {
    const { ref, data: cur } = await loadAttempt(attemptId, tx);
    if (!cur || cur.grading?.leaseId !== leaseId) return { state: 'lease_lost' };
    const prevBoard = await tx.get(boardRef(cur.runId));
    const at = nowIso();
    if (!outcome.ok) {
      const tries = cur.grading?.tries || 1;
      const queueFull = outcome.error === 'queue_full';
      const giveUp = !queueFull && (force || tries >= MAX_AUTO_TRIES);
      const delaySec = queueFull ? Math.max(10, Number(outcome.retryAfter) || 30) : 30 * tries;
      tx.update(ref, {
        status: giveUp ? 'grading_error' : 'grading',
        'grading.status': giveUp ? 'failed' : 'retry',
        'grading.lastError': String(outcome.error || 'unknown').slice(0, 60),
        'grading.lastErrorAt': at,
        'grading.leaseId': null,
        'grading.lockUntil': null,
        'grading.nextTryAt': giveUp ? null : new Date(Date.now() + delaySec * 1000).toISOString(),
        ...(queueFull ? { 'grading.tries': Math.max(0, tries - 1) } : {}),
      });
      return { state: giveUp ? 'grading_error' : 'retry', error: outcome.error };
    }
    const open = {};
    for (const q of openQs) {
      const existingManual = cur.open?.[q.id]?.source === 'manual' ? cur.open[q.id] : null;
      if (existingManual) {
        open[q.id] = existingManual;
        continue;
      }
      if (results[q.id]) {
        open[q.id] = results[q.id];
        continue;
      }
      const item = outcome.items[q.id];
      const steering = looksLikeInstruction(cur.answers?.[q.id]);
      open[q.id] = {
        score: item.score,
        feedback: item.feedback,
        needsReview: item.needsReview || steering,
        reviewReason: steering ? 'instruction_in_answer' : item.reviewReason,
        source: 'gemini',
        model: outcome.model,
        at,
      };
    }
    const totals = openTotals(bank, open);
    const status = totals.review ? 'needs_review' : 'graded';
    const after = {
      ...cur,
      open,
      openScore: totals.score,
      totalScore: cur.mcqScore + totals.score,
      status,
    };
    tx.update(ref, {
      open,
      openScore: totals.score,
      totalScore: after.totalScore,
      percent: percentOf(after.totalScore, cur.maxScore || QUIZ_MAX_SCORE),
      status,
      gradedAt: at,
      'grading.status': 'done',
      'grading.model': outcome.model || null,
      'grading.bankVersion': bank.version || 1,
      'grading.leaseId': null,
      'grading.lockUntil': null,
      'grading.nextTryAt': null,
      'grading.lastError': null,
    });
    writeBoard(tx, cur.runId, cur.workId, prevBoard.exists ? prevBoard.data() : null, after);
    if (actor) audit(tx, actor, 'quiz_regrade', 'quiz_attempt', attemptId, null, { status, openScore: totals.score });
    return { state: status };
  });
}

// ---------- background processing ----------
let lastSweep = 0;
function sweepSoon() {
  if (Date.now() - lastSweep < 20000) return;
  lastSweep = Date.now();
  sweepExpired(20).catch(() => {});
}

// Closes attempts whose time is over even if no browser is open any more.
export async function sweepExpired(limit = 50) {
  const snap = await coll('quiz_attempts')
    .where('status', '==', 'in_progress')
    .where('expiresAt', '<=', nowIso())
    .limit(limit)
    .get();
  let closed = 0;
  for (const d of snap.docs) {
    if (await finalizeIfExpired(d.id)) closed += 1;
  }
  return closed;
}

/** Closes expired attempts and checks queued ones within a time budget. */
export async function processQueue({ budgetMs = 20000, limit = 6 } = {}) {
  const started = Date.now();
  const closed = await sweepExpired(50);
  const snap = await coll('quiz_attempts').where('status', '==', 'grading').limit(40).get();
  const nowMs = Date.now();
  const due = snap.docs
    .map((d) => d.data())
    .filter((a) => !(a.grading?.lockUntil && Date.parse(a.grading.lockUntil) > nowMs) && !(a.grading?.nextTryAt && Date.parse(a.grading.nextTryAt) > nowMs))
    .sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));
  const outcomes = {};
  let checked = 0;
  for (const a of due) {
    if (checked >= limit || Date.now() - started > budgetMs) break;
    const r = await gradeAttempt(a.id);
    outcomes[r.state] = (outcomes[r.state] || 0) + 1;
    checked += 1;
  }
  return { closed, checked, remaining: Math.max(0, due.length - checked), outcomes };
}

// ---------- staff ----------
function staffAttemptRow(a) {
  return {
    id: a.id, runId: a.runId, workId: a.workId, firstName: a.firstName, lastName: a.lastName, publicName: a.publicName,
    className: a.className, classId: a.classId, shanyrakName: a.shanyrakName, status: a.status,
    startedAt: a.startedAt, expiresAt: a.expiresAt, submittedAt: a.submittedAt || null, finalizedBy: a.finalizedBy || null,
    durationSec: a.durationSec ?? null, mcqScore: a.mcqScore ?? null, openScore: a.openScore ?? null,
    totalScore: a.totalScore ?? null, percent: a.totalScore === undefined || a.totalScore === null ? null : percentOf(a.totalScore, a.maxScore || QUIZ_MAX_SCORE),
    excluded: a.excluded === true, excludedReason: a.excludedReason || '', duplicateReview: a.duplicateReview || null,
    retakeGranted: a.retakeGranted === true, grading: { status: a.grading?.status || null, tries: a.grading?.tries || 0, lastError: a.grading?.lastError || null },
    needsReviewCount: Object.values(a.open || {}).filter((r) => r.needsReview).length,
    answered: Object.values(a.answers || {}).filter((v) => String(v || '').trim()).length,
  };
}

function bankSummary(bank) {
  if (!bank) return null;
  const open = bank.questions.filter((q) => q.type === 'open');
  return {
    version: bank.version || 1,
    questions: bank.questions.length,
    mcq: bank.questions.length - open.length,
    open: open.length,
    referencesFilled: open.filter((q) => q.reference).length,
    referencesApproved: bank.referencesApproved === true,
    approvedAt: bank.approvedAt || null,
    approvedBy: bank.approvedByEmail || null,
    sourceTextLength: String(bank.sourceText || '').length,
    importedAt: bank.importedAt || null,
  };
}

export async function staffOverview(query = {}) {
  const [works, runs] = await Promise.all([loadWorks(), loadRuns()]);
  const banks = await Promise.all(works.map((w) => readBank(w.id)));
  runs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const runId = isRunId(query.runId) ? query.runId : (runs.find((r) => r.status === 'open') || runs[0])?.id;
  let attempts = [];
  let board = null;
  if (runId) {
    const [snap, b] = await Promise.all([
      coll('quiz_attempts').where('runId', '==', runId).get(),
      boardRef(runId).get(),
    ]);
    attempts = snap.docs.map((d) => staffAttemptRow(d.data())).sort((a, b2) => String(b2.startedAt).localeCompare(String(a.startedAt)));
    board = b.exists ? b.data() : null;
  }
  const counts = {};
  for (const a of attempts) counts[a.status] = (counts[a.status] || 0) + 1;
  return {
    serverNow: nowIso(),
    graderConfigured: Boolean(graderConfig()),
    works: works.map((w, i) => ({ ...w, bank: bankSummary(banks[i]) })),
    runs: runs.map((r) => ({ ...publicRun(r), createdAt: r.createdAt, createdByEmail: r.createdByEmail || '' })),
    runId: runId || null,
    attempts,
    counts,
    board: board ? { totals: board.totals, updatedAt: board.updatedAt } : null,
  };
}

export async function staffAttempt(attemptId) {
  const { data } = await loadAttempt(attemptId);
  if (!data) fail(404, 'attempt_not_found');
  const bank = await readBank(data.workId);
  const { tokenHash: _t, ipKey: _ip, ...rest } = data; // eslint-disable-line no-unused-vars
  return {
    attempt: { ...staffAttemptRow(data), answers: data.answers || {}, open: data.open || {}, mcqResults: data.mcqResults || {}, manualLog: data.manualLog || [], grading: rest.grading || {} },
    questions: bank ? bank.questions : [],
    rubric: bank?.rubric || null,
  };
}

export async function getBankForStaff(workId) {
  if (!isWorkId(workId)) fail(400, 'bad_id');
  const bank = await readBank(workId);
  if (!bank) return { bank: null };
  return { bank: { ...bank, sourceText: bank.sourceText || '' } };
}

function questionSignature(questions) {
  return sha256(JSON.stringify(questions.map((q) => [q.id, q.type, q.prompt, q.type === 'mcq' ? q.correct : '', q.type === 'mcq' ? q.options : []])));
}

export async function importBank(actor, body) {
  let raw = body.bank;
  if (!raw && typeof body.json === 'string') {
    try {
      raw = JSON.parse(str(body.json, { max: 180000, field: 'json' }));
    } catch (err) {
      if (err?.status) throw err;
      fail(400, 'invalid_json');
    }
  }
  const { bank, errors } = validateBank(raw);
  if (!bank) fail(400, 'invalid_bank', { details: errors.slice(0, 10) });
  const workId = bank.work.id;
  const ref = coll('quiz_banks').doc(workId);
  const prev = await readBank(workId);
  const used = await coll('quiz_attempts').where('workId', '==', workId).limit(1).get();
  if (prev && !used.empty && questionSignature(prev.questions) !== questionSignature(bank.questions)) fail(409, 'bank_in_use');
  // Reference answers already entered by a teacher are kept when the file has none.
  const prevById = new Map((prev?.questions || []).map((q) => [q.id, q]));
  const questions = bank.questions.map((q) => {
    if (q.type !== 'open') return q;
    const p = prevById.get(q.id);
    return p && !q.reference ? { ...q, reference: p.reference || '', accepted: p.accepted || [], evidence: p.evidence || '' } : q;
  });
  const referencesChanged = !prev || JSON.stringify(questions.filter((q) => q.type === 'open').map((q) => [q.reference, q.accepted, q.evidence]))
    !== JSON.stringify((prev.questions || []).filter((q) => q.type === 'open').map((q) => [q.reference, q.accepted, q.evidence]));
  const at = nowIso();
  const data = {
    ...bank,
    questions,
    version: (prev?.version || 0) + 1,
    sourceText: prev?.sourceText || '',
    referencesApproved: prev?.referencesApproved === true && !referencesChanged,
    approvedAt: prev?.referencesApproved && !referencesChanged ? prev.approvedAt : null,
    approvedByEmail: prev?.referencesApproved && !referencesChanged ? prev.approvedByEmail : null,
    importedAt: at,
    importedByEmail: actor.email,
  };
  const def = DEFAULT_WORKS.find((w) => w.id === workId) || {};
  const card = {
    id: workId,
    title: bank.work.title,
    author: bank.work.author,
    language: bank.work.language,
    durationSec: QUIZ_DURATION_SEC,
    mcqCount: questions.filter((q) => q.type === 'mcq').length,
    openCount: questions.filter((q) => q.type === 'open').length,
    maxScore: maxScoreOf(questions),
    coverUrl: str(body.coverUrl, { max: 500 }) || def.coverUrl || '',
    description: str(body.description, { max: 300 }) || def.description || '',
    ready: true,
    updatedAt: at,
  };
  const batch = db().batch();
  batch.set(ref, data);
  batch.set(coll('quiz_works').doc(workId), card, { merge: true });
  audit(batch, actor, prev ? 'quiz_bank_update' : 'quiz_bank_import', 'quiz_bank', workId,
    prev ? { version: prev.version } : null, { version: data.version, questions: questions.length });
  await batch.commit();
  return bankSummary(data);
}

/**
 * Saves the reference answers / accepted variants / evidence of the open questions
 * and the excerpt of the work. approve=true marks them as approved by a teacher;
 * only then are open answers checked automatically.
 */
export async function saveReferences(actor, workId, body) {
  if (!isWorkId(workId)) fail(400, 'bad_id');
  const ref = coll('quiz_banks').doc(workId);
  const approve = bool(body.approve);
  const result = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) fail(404, 'bank_not_found');
    const bank = snap.data();
    const input = body.references && typeof body.references === 'object' ? body.references : {};
    const questions = bank.questions.map((q) => {
      if (q.type !== 'open' || !input[q.id]) return q;
      const r = input[q.id];
      return {
        ...q,
        reference: str(r.reference, { max: 2500, field: `${q.id}.reference` }),
        accepted: (Array.isArray(r.accepted) ? r.accepted : String(r.accepted || '').split('\n'))
          .map((x) => str(x, { max: 600, field: `${q.id}.accepted` })).filter(Boolean).slice(0, 10),
        evidence: str(r.evidence, { max: 4000, field: `${q.id}.evidence` }),
      };
    });
    const sourceText = body.sourceText === undefined ? bank.sourceText || '' : str(body.sourceText, { max: SOURCE_TEXT_MAX, field: 'sourceText' });
    const changed = JSON.stringify(questions) !== JSON.stringify(bank.questions) || sourceText !== (bank.sourceText || '');
    if (approve && !referencesComplete(questions)) fail(400, 'references_incomplete');
    const approved = approve ? true : bank.referencesApproved === true && !changed;
    const at = nowIso();
    const update = {
      questions,
      sourceText,
      version: changed || approve ? (bank.version || 1) + 1 : bank.version || 1,
      referencesApproved: approved,
      approvedAt: approve ? at : approved ? bank.approvedAt : null,
      approvedByEmail: approve ? actor.email : approved ? bank.approvedByEmail : null,
      referencesUpdatedAt: at,
    };
    tx.update(ref, update);
    audit(tx, actor, approve ? 'quiz_references_approve' : 'quiz_references_save', 'quiz_bank', workId,
      { version: bank.version, approved: bank.referencesApproved === true }, { version: update.version, approved, sourceTextLength: sourceText.length });
    return { ...bank, ...update };
  });
  // Attempts that waited for approved references go to the check queue.
  let released = 0;
  if (result.referencesApproved) {
    const waiting = await coll('quiz_attempts').where('workId', '==', workId).where('status', '==', 'submitted').get();
    for (const d of waiting.docs) {
      await d.ref.update({ status: 'grading', 'grading.status': 'queued', 'grading.tries': 0, 'grading.nextTryAt': null });
      released += 1;
    }
  }
  return { ...bankSummary(result), released };
}

export async function createRun(actor, body) {
  const workId = String(body.workId || '');
  if (!isWorkId(workId)) fail(400, 'bad_id', { field: 'workId' });
  const bank = await readBank(workId);
  if (!bank) fail(409, 'quiz_not_ready');
  const school = await getSchool();
  const runs = await loadRuns();
  const open = bool(body.open);
  if (open && runs.some((r) => r.workId === workId && r.status === 'open')) fail(409, 'run_already_open');
  const id = `run_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${randomId(4)}`;
  const at = nowIso();
  const run = {
    id,
    workId,
    title: str(body.title, { max: 120 }) || `${bank.work.title} · ${at.slice(0, 10)}`,
    academicYear: school.currentAcademicYear,
    status: open ? 'open' : 'draft',
    revealAnswers: body.revealAnswers === 'never' ? 'never' : 'after_close',
    createdAt: at,
    createdBy: actor.uid,
    createdByEmail: actor.email,
    openedAt: open ? at : null,
    closedAt: null,
  };
  const batch = db().batch();
  batch.set(coll('quiz_runs').doc(id), run);
  batch.set(boardRef(id), { runId: id, workId, ...buildBoard([]), updatedAt: at, version: 0 });
  audit(batch, actor, 'quiz_run_create', 'quiz_run', id, null, { workId, status: run.status });
  await batch.commit();
  return publicRun(run);
}

export async function setRunStatus(actor, runId, body) {
  if (!isRunId(runId)) fail(400, 'bad_id');
  const status = body.status;
  if (!['open', 'closed'].includes(status)) fail(400, 'bad_value', { field: 'status' });
  const ref = coll('quiz_runs').doc(runId);
  const runs = await loadRuns();
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) fail(404, 'run_not_found');
    const run = snap.data();
    if (status === 'open' && runs.some((r) => r.workId === run.workId && r.status === 'open' && r.id !== runId)) fail(409, 'run_already_open');
    const at = nowIso();
    const update = {
      status,
      ...(status === 'open' ? { openedAt: run.openedAt || at, closedAt: null } : { closedAt: at }),
      ...(body.revealAnswers ? { revealAnswers: body.revealAnswers === 'never' ? 'never' : 'after_close' } : {}),
    };
    tx.update(ref, update);
    audit(tx, actor, 'quiz_run_status', 'quiz_run', runId, { status: run.status }, { status, revealAnswers: update.revealAnswers || run.revealAnswers });
    return publicRun({ ...run, ...update, id: runId });
  });
}

// Shared shape of an administrator change of an attempt.
async function changeAttempt(actor, attemptId, note, mutate) {
  const comment = str(note, { max: 500, min: 3, required: true, field: 'comment' });
  return db().runTransaction(async (tx) => {
    const { ref, data } = await loadAttempt(attemptId, tx);
    if (!data) fail(404, 'attempt_not_found');
    const bank = await readBank(data.workId, tx);
    const prevBoard = await tx.get(boardRef(data.runId));
    const { update, action, before, after } = mutate(data, bank, comment);
    const next = { ...data, ...update };
    const logItem = { at: nowIso(), byUid: actor.uid, byEmail: actor.email, action, comment, before, after };
    tx.update(ref, { ...update, manualLog: [...(data.manualLog || []), logItem].slice(-100) });
    writeBoard(tx, data.runId, data.workId, prevBoard.exists ? prevBoard.data() : null, next);
    audit(tx, actor, action, 'quiz_attempt', attemptId, before, after, comment);
    return staffAttemptRow(next);
  });
}

export async function setOpenScore(actor, attemptId, body) {
  const questionId = String(body.questionId || '');
  const score = int(body.score, { min: 0, max: OPEN_MAX_POINTS, field: 'score' });
  return changeAttempt(actor, attemptId, body.comment, (a, bank, comment) => {
    if (!FINAL_STATUSES.includes(a.status)) fail(409, 'attempt_in_progress');
    const q = bank?.questions.find((x) => x.id === questionId && x.type === 'open');
    if (!q) fail(400, 'unknown_question');
    const prev = a.open?.[questionId] || null;
    const open = {
      ...(a.open || {}),
      [questionId]: {
        score, feedback: prev?.feedback || '', needsReview: false, reviewReason: null, source: 'manual',
        by: actor.email, at: nowIso(), comment, previous: prev ? { score: prev.score, source: prev.source || null } : null,
      },
    };
    const totals = openTotals(bank, open);
    const update = { open };
    if (totals.complete) {
      Object.assign(update, {
        openScore: totals.score,
        totalScore: a.mcqScore + totals.score,
        percent: percentOf(a.mcqScore + totals.score, a.maxScore || QUIZ_MAX_SCORE),
        status: totals.review ? 'needs_review' : 'graded',
        ...(totals.review ? {} : { gradedAt: a.gradedAt || nowIso(), 'grading.status': 'done' }),
      });
    }
    return {
      update,
      action: 'quiz_score_change',
      before: { questionId, score: prev?.score ?? null, total: a.totalScore ?? null },
      after: { questionId, score, total: update.totalScore ?? a.totalScore ?? null },
    };
  });
}

// Accepts the model scores of the answers flagged for review as they are.
export async function confirmReview(actor, attemptId, body) {
  return changeAttempt(actor, attemptId, body.comment, (a, bank) => {
    if (a.status !== 'needs_review') fail(409, 'bad_transition');
    const open = Object.fromEntries(Object.entries(a.open || {}).map(([k, r]) => [k, r.needsReview ? { ...r, needsReview: false, confirmedBy: actor.email } : r]));
    const totals = openTotals(bank, open);
    if (!totals.complete) fail(409, 'scores_incomplete');
    return {
      update: { open, openScore: totals.score, totalScore: a.mcqScore + totals.score, percent: percentOf(a.mcqScore + totals.score, a.maxScore || QUIZ_MAX_SCORE), status: 'graded', gradedAt: nowIso() },
      action: 'quiz_review_confirm',
      before: { status: a.status },
      after: { status: 'graded', total: a.mcqScore + totals.score },
    };
  });
}

export async function setExcluded(actor, attemptId, body) {
  const excluded = bool(body.excluded);
  return changeAttempt(actor, attemptId, body.comment, (a) => ({
    update: { excluded, excludedReason: excluded ? str(body.comment, { max: 500 }) : '', ...(a.duplicateReview === 'pending' && excluded ? { duplicateReview: 'rejected' } : {}) },
    action: excluded ? 'quiz_attempt_exclude' : 'quiz_attempt_include',
    before: { excluded: a.excluded === true },
    after: { excluded },
  }));
}

export async function decideDuplicate(actor, attemptId, body) {
  const approve = body.decision === 'approve';
  return changeAttempt(actor, attemptId, body.comment, (a) => {
    if (a.duplicateReview !== 'pending') fail(409, 'already_decided');
    return {
      update: approve ? { duplicateReview: 'approved' } : { duplicateReview: 'rejected', excluded: true, excludedReason: 'duplicate' },
      action: approve ? 'quiz_duplicate_approve' : 'quiz_duplicate_reject',
      before: { duplicateReview: 'pending' },
      after: { duplicateReview: approve ? 'approved' : 'rejected' },
    };
  });
}

// Lets the participant take the test again: the old attempt leaves the ranking
// and no longer blocks a new start under the same name and class.
export async function allowRetake(actor, attemptId, body) {
  return changeAttempt(actor, attemptId, body.comment, (a) => {
    if (a.status === 'in_progress') fail(409, 'attempt_in_progress');
    return {
      update: { retakeGranted: true, excluded: true, excludedReason: 'retake' },
      action: 'quiz_retake_allow',
      before: { excluded: a.excluded === true },
      after: { excluded: true, retakeGranted: true },
    };
  });
}

export async function regrade(actor, attemptId) {
  const { data } = await loadAttempt(attemptId);
  if (!data) fail(404, 'attempt_not_found');
  if (data.status === 'in_progress') fail(409, 'attempt_in_progress');
  if (data.status === 'graded') fail(409, 'already_graded');
  if (data.status === 'submitted') {
    const bank = await readBank(data.workId);
    if (!bank?.referencesApproved) fail(409, 'references_not_approved');
  }
  return gradeAttempt(attemptId, { force: true, actor });
}

export async function exportRows(query = {}) {
  const runId = String(query.runId || '');
  if (!isRunId(runId)) fail(400, 'bad_id');
  const [snap, boardSnap] = await Promise.all([coll('quiz_attempts').where('runId', '==', runId).get(), boardRef(runId).get()]);
  const ranks = new Map((boardSnap.exists ? boardSnap.data().students : []).map((s) => [s.pid, s.rank]));
  return snap.docs.map((d) => {
    const a = d.data();
    return {
      rank: ranks.get(a.publicId) ?? '',
      ...staffAttemptRow(a),
      open: Object.fromEntries(Object.entries(a.open || {}).map(([k, r]) => [k, r.score])),
    };
  });
}
