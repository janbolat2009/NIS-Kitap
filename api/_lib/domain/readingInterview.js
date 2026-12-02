import { randomInt, randomUUID } from 'node:crypto';
import { db, Timestamp } from '../admin.js';
import { assertNotSelf } from '../auth.js';
import { fail, id, str } from '../http.js';
import { isSchoolEmail } from '../../../src/lib/roles.js';
import { contactDetailErrors, sanitizeReviewText } from '../../../src/lib/reviews.js';
import { assessAnswer, interviewModelConfig } from './interviewModel.js';
import { interviewBook, interviewMaterial } from './interviewMaterials.js';
import { readingProgress } from './readingProgress.js';
import { rateLimit } from '../rateLimit.js';
import { resolveTrackable } from '../catalog.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const DURATION = 20 * 60_000;
const COOLDOWN = 30 * 60_000;
const RETENTION = 30 * DAY;
const KINDS = ['fact', 'fact', 'understanding', 'interpretation'];
const coll = (name) => db().collection(name);
const attempts = () => coll('reading_interviews');
const stateRef = (uid, hundredId) => coll('reading_interview_state').doc(`${uid}__${hundredId}`);
const progressRef = (id) => coll('reading_progress').doc(id);
const readerUsage = (uid) => coll('reading_interview_usage').doc(uid);
const dailyBudget = () => coll('reading_interview_usage').doc('__global');

function mustBeReader(actor) {
  if (actor.role !== 'student' || !isSchoolEmail(actor.email)) fail(403, 'school_email_required');
}

function resultOf(turns) {
  const score = turns.reduce((sum, turn) => sum + (turn.score ?? 0), 0);
  if (turns.some((turn) => turn.uncertain) || score === 4 || score === 5) return { score, status: 'needs_review' };
  if (score >= 6 && turns.slice(0, 2).every((turn) => turn.score >= 1)) return { score, status: 'passed' };
  return { score, status: 'retry' };
}

export function nextInterviewQuestion(questions, turns) {
  const kind = KINDS[turns.length];
  if (!kind) return null;
  const candidates = questions.filter((q) => q.kind === kind && !turns.some((turn) => turn.questionId === q.id));
  const recent = turns.at(-1);
  const weak = [...turns].reverse().find((turn) => turn.uncertain || turn.score < 2);
  let preferred = candidates;
  if (kind === 'fact' && recent) preferred = candidates.filter((q) => q.topic !== recent.topic);
  if (kind === 'understanding' && weak) preferred = candidates.filter((q) => q.topic === weak.topic);
  const pool = preferred.length ? preferred : candidates;
  return pool[randomInt(pool.length)];
}

function visibleAttempt(attempt, now = Date.now()) {
  if (!attempt || attempt.purgeAt.toMillis() <= now) return null;
  const status = attempt.status === 'active' && attempt.expiresAt <= now ? 'expired' : attempt.status;
  const question = status === 'active' ? attempt.questions.find((q) => q.id === attempt.questionId) : null;
  return {
    id: attempt.id, status, language: attempt.language, expiresAt: attempt.expiresAt, score: attempt.score ?? null,
    total: KINDS.length, maxScore: KINDS.length * 2,
    question: question && { id: question.id, text: question.prompts[attempt.language], number: attempt.turns.length + 1 },
    turns: attempt.turns.map(({ questionId, question, answer, kind, score, uncertain }) => ({ questionId, question, answer, kind, score, uncertain })),
  };
}

function dayBucket(data, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  return data?.day === day ? data : { day, starts: 0, modelCalls: 0 };
}

export async function myInterview(actor, hundredId) {
  const book = interviewBook(hundredId);
  const bank = await interviewMaterial(book);
  const required = Boolean(bank);
  const available = required && Boolean(interviewModelConfig()) && actor.role === 'student';
  const state = (await stateRef(actor.uid, book.hundredId).get()).data();
  const attempt = state?.attemptId ? visibleAttempt((await attempts().doc(state.attemptId).get()).data()) : null;
  return { required, available, attempt, resume: Boolean(attempt?.status === 'active') };
}

export async function startInterview(actor, body) {
  mustBeReader(actor);
  const book = interviewBook(body.hundredId);
  if (!interviewModelConfig()) fail(503, 'interview_unavailable');
  await rateLimit(`interview_start_${actor.uid}`, { limit: 30, windowSec: 3600 });
  const ref = attempts().doc();
  const state = stateRef(actor.uid, book.hundredId);
  const usage = readerUsage(actor.uid);
  const now = Date.now();
  return db().runTransaction(async (tx) => {
    const [bank, progress, stateSnap, usageSnap] = await Promise.all([
      interviewMaterial(book, tx), readingProgress(tx, actor.uid, book), tx.get(state), tx.get(usage),
    ]);
    if (!bank) fail(409, 'interview_unavailable');
    if (progress.get('status') !== 'finished') fail(409, 'bad_transition');
    if (['pending', 'confirmed'].includes(progress.get('verificationStatus'))) fail(409, 'interview_pending');
    const previous = stateSnap.data() || {};
    if (previous.attemptId) {
      const prior = (await tx.get(attempts().doc(previous.attemptId))).data();
      if (prior?.status === 'active' && prior.expiresAt > now) return visibleAttempt(prior, now);
    }
    const recent = (previous.recent || []).filter((started) => now - started < 7 * DAY);
    const daily = dayBucket(usageSnap.data(), now);
    if ((!previous.staffRetry && recent.length >= 3) || recent.length >= 4 || daily.starts >= 5) fail(429, 'interview_limit');
    if (!previous.staffRetry && recent.length && now - recent.at(-1) < COOLDOWN) fail(429, 'interview_cooldown');
    const language = bank.questions.every((q) => Object.hasOwn(q.prompts, body.locale)) ? body.locale : bank.language;
    const question = nextInterviewQuestion(bank.questions, []);
    const attempt = {
      id: ref.id, uid: actor.uid, bookId: book.bookId, hundredId: book.hundredId, progressId: progress.id,
      language, status: 'active', rubricVersion: bank.rubricVersion, bankVersion: bank.version,
      questions: bank.questions, sources: bank.sources, questionId: question.id,
      turns: [], expiresAt: now + DURATION, purgeAt: Timestamp.fromMillis(now + RETENTION), startedAt: now,
    };
    tx.create(ref, attempt);
    tx.set(state, { attemptId: ref.id, recent: [...recent, now], staffRetry: false, purgeAt: new Date(now + RETENTION) });
    tx.set(usage, { ...daily, starts: daily.starts + 1, purgeAt: new Date(now + 2 * DAY) });
    return visibleAttempt(attempt, now);
  });
}

export async function answerInterview(actor, attemptId, body) {
  mustBeReader(actor);
  const ref = attempts().doc(id(attemptId, 'attemptId'));
  const questionId = id(body.questionId, 'questionId');
  if (typeof body.answer !== 'string') fail(400, 'bad_value', { field: 'answer' });
  const answer = str(sanitizeReviewText(body.answer), { required: true, max: 900, field: 'answer' });
  if (contactDetailErrors(answer).length) fail(400, 'interview_contact_details');
  await rateLimit(`interview_answer_${actor.uid}`, { limit: 48, windowSec: 3600 });
  const now = Date.now();
  const lease = randomUUID();
  const config = interviewModelConfig();
  const claim = await db().runTransaction(async (tx) => {
    const attempt = (await tx.get(ref)).data();
    if (!attempt || attempt.uid !== actor.uid) fail(404, 'not_found');
    if (attempt.purgeAt.toMillis() <= now) fail(404, 'not_found');
    if (attempt.turns.some((turn) => turn.questionId === questionId)) return { attempt, replay: true };
    if (attempt.expiresAt <= now) fail(409, 'interview_expired');
    if (attempt.status !== 'active' || attempt.questionId !== questionId) fail(409, 'interview_turn');
    if (attempt.leaseUntil > now) fail(409, 'interview_busy');
    const [progress, state, user, global] = await Promise.all([
      tx.get(progressRef(attempt.progressId)), tx.get(stateRef(actor.uid, attempt.hundredId)),
      tx.get(readerUsage(actor.uid)), tx.get(dailyBudget()),
    ]);
    if (state.get('attemptId') !== ref.id || progress.get('hundredId') !== attempt.hundredId
        || progress.get('status') !== 'finished' || ['pending', 'confirmed'].includes(progress.get('verificationStatus'))) fail(409, 'bad_transition');
    const dayUser = dayBucket(user.data(), now);
    const dayGlobal = dayBucket(global.data(), now);
    if (dayUser.modelCalls >= 12) fail(429, 'interview_limit');
    if (config && dayGlobal.modelCalls >= 120) fail(429, 'interview_budget');
    tx.update(ref, { lease, leaseUntil: now + 25_000 });
    if (config) {
      tx.set(user.ref, { ...dayUser, modelCalls: dayUser.modelCalls + 1, purgeAt: new Date(now + 2 * DAY) });
      tx.set(global.ref, { ...dayGlobal, modelCalls: dayGlobal.modelCalls + 1 });
    }
    return { attempt, question: attempt.questions.find((q) => q.id === questionId) };
  });
  if (claim.replay) return visibleAttempt(claim.attempt);
  const { attempt, question } = claim;
  const assessment = await assessAnswer(config, question, attempt.language, answer);
  const turns = [...attempt.turns, {
    questionId, question: question.prompts[attempt.language], kind: question.kind, topic: question.topic, answer, ...assessment,
  }];
  const next = nextInterviewQuestion(attempt.questions, turns);
  const result = next ? { status: 'active', score: null } : resultOf(turns);
  return db().runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    const progress = await tx.get(progressRef(attempt.progressId));
    if (current?.lease !== lease || current.status !== 'active' || current.questionId !== questionId) fail(409, 'interview_turn');
    if (progress.get('hundredId') !== attempt.hundredId || progress.get('status') !== 'finished'
        || ['pending', 'confirmed'].includes(progress.get('verificationStatus'))) {
      tx.update(ref, { lease: '', leaseUntil: 0 });
      return visibleAttempt(current);
    }
    const updated = { ...result, turns, questionId: next?.id || '', lease: '', leaseUntil: 0 };
    if (!next) updated.completedAt = Date.now();
    tx.update(ref, updated);
    if (['passed', 'needs_review'].includes(result.status)) {
      const at = new Date(updated.completedAt).toISOString();
      tx.update(progress.ref, {
        verificationStatus: 'pending', method: 'interview', interviewId: ref.id, interviewResult: result.status, requestedAt: at,
        updatedAt: at, review: '', rating: null, publishReview: false, decisionNote: '',
        history: [...(progress.get('history') || []).slice(-20), { status: 'pending', at, by: actor.uid, role: actor.role, note: '' }],
      });
      tx.create(coll('reading_events').doc(), {
        uid: actor.uid, actorUid: actor.uid, source: 'api', type: 'verification_request',
        bookId: attempt.bookId, bookTitle: progress.get('bookTitle'), bookAuthor: progress.get('bookAuthor'),
        isHundred: true, occurredAt: at, metadata: { method: 'interview' },
      });
    }
    return visibleAttempt({ ...current, ...updated });
  });
}

export async function linkedInterview(tx, progress, progressId) {
  if (!progress.interviewId) return null;
  const ref = attempts().doc(progress.interviewId);
  const attempt = (await (tx ? tx.get(ref) : ref.get())).data();
  if (!attempt || attempt.uid !== progress.uid || attempt.hundredId !== progress.hundredId || attempt.progressId !== progressId
      || attempt.purgeAt.toMillis() <= Date.now()) return null;
  return { ref, attempt };
}

export async function staffInterview(actor, progressId) {
  const progress = (await progressRef(id(progressId, 'progressId')).get()).data();
  if (!progress) fail(404, 'not_found');
  assertNotSelf(actor, progress.uid);
  const linked = await linkedInterview(null, progress, progressId);
  if (!linked) fail(404, 'not_found');
  return staffAttemptView(linked.attempt);
}

function staffAttemptView(attempt) {
  return {
    ...visibleAttempt(attempt), rubricVersion: attempt.rubricVersion, bankVersion: attempt.bankVersion,
    turns: attempt.turns.map((turn) => {
      const question = attempt.questions.find((q) => q.id === turn.questionId);
      return { ...turn, criteria: question.criteria, source: question.source };
    }),
  };
}

export async function studentInterviewHistory(actor, uid) {
  const studentId = id(uid, 'uid');
  assertNotSelf(actor, studentId);
  const now = Date.now();
  const rows = await attempts().where('uid', '==', studentId).orderBy('startedAt', 'desc').limit(150)
    .select('hundredId', 'startedAt', 'purgeAt', 'status', 'expiresAt', 'librarianDecision').get();
  return rows.docs.filter((row) => row.get('purgeAt').toMillis() > now).map((row) => {
    const { hundredId, startedAt, status, expiresAt, librarianDecision } = row.data();
    return {
      id: row.id, title: resolveTrackable('', hundredId)?.title || hundredId, startedAt,
      status: status === 'active' && expiresAt <= now ? 'expired' : status, librarianDecision: librarianDecision || '',
    };
  });
}

export async function studentInterviewAttempt(actor, uid, attemptId) {
  const studentId = id(uid, 'uid');
  assertNotSelf(actor, studentId);
  const attempt = (await attempts().doc(id(attemptId, 'attemptId')).get()).data();
  if (!attempt || attempt.uid !== studentId || attempt.purgeAt.toMillis() <= Date.now()) fail(404, 'not_found');
  return staffAttemptView(attempt);
}

export function allowInterviewRetry(tx, progress) {
  tx.set(stateRef(progress.uid, progress.hundredId), { staffRetry: true, purgeAt: new Date(Date.now() + RETENTION) }, { merge: true });
}

export async function purgeReadingInterviews() {
  let deleted = 0;
  for (const name of ['reading_interviews', 'reading_interview_state', 'reading_interview_usage']) {
    const old = await coll(name).where('purgeAt', '<=', new Date()).limit(1500).get();
    // Precondition protects a state document whose retention was just renewed.
    for (let i = 0; i < old.docs.length; i += 450) {
      const batch = db().batch();
      const chunk = old.docs.slice(i, i + 450);
      for (const doc of chunk) batch.delete(doc.ref, { lastUpdateTime: doc.updateTime });
      try {
        await batch.commit();
        deleted += chunk.length;
      } catch (err) {
        if (![9, 5].includes(err.code)) throw err;
        for (const doc of chunk) {
          await doc.ref.delete({ lastUpdateTime: doc.updateTime }).then(() => { deleted += 1; }).catch((error) => {
            if (![9, 5].includes(error.code)) throw error;
          });
        }
      }
    }
  }
  return deleted;
}
