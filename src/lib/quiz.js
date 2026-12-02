// «Әдеби квиз» — logic shared by the server (api/_lib/domain/quiz*.js), the pages
// and the tests. Nothing here is secret: answer keys, reference answers and
// criteria live only in Firestore (quiz_banks, server-only) and are imported by an
// administrator from a private file that is not part of the repository.
//
// Scoring (fixed by the task):
//   multiple choice  0.5 point for the right option, 0 otherwise      (10 × 0.5 = 5)
//   open question    rubric level 0, 1 or 2 (teacher criteria, Gemini check);
//                    one level is worth 0.25 point → 0 / 0.25 / 0.5    (10 × 0.5 = 5)
//   total            10, percent = total / 10 × 100
// All values are multiples of 0.25, so the sums are exact in floating point.
// The 18–20 / 14–17 / 10–13 / 0–9 bands of the document describe the open part in
// rubric levels (max 20) only and are never applied to the total.
import { OFFICIAL_PROGRAM } from './birgeOfficial.js';
import { cleanPersonName, publicShortName, compareClassNames } from './school.js';

export const QUIZ_DURATION_SEC = 1200;
export const OPEN_ANSWER_MAX = 1500;
export const QUIZ_MAX_SCORE = 10;
export const MCQ_POINTS = 0.5;
// Rubric levels of an open answer (0, 1, 2) and the points one level is worth.
export const OPEN_MAX_POINTS = 2;
export const OPEN_LEVEL_POINTS = 0.25;
export const openPoints = (level) => (Number(level) || 0) * OPEN_LEVEL_POINTS;
export const ATTEMPT_STATUSES = ['in_progress', 'submitted', 'grading', 'graded', 'needs_review', 'grading_error'];
// Statuses after which the answers can no longer change.
export const FINAL_STATUSES = ['submitted', 'grading', 'graded', 'needs_review', 'grading_error'];
export const BANK_FORMAT = 'nis-kitap-quiz-bank/1';

const cover = (birgeId) => OFFICIAL_PROGRAM.find((b) => b.id === birgeId)?.coverUrl || '';

// Public description of the works that can have a quiz. A new work is added by
// importing its bank in /admin/quiz (the public card is then stored in quiz_works);
// this list only gives the first work a card before its bank is imported.
export const DEFAULT_WORKS = Object.freeze([
  Object.freeze({
    id: 'darigerdin-ushinshi-qaruy',
    title: 'Дәрігердің үшінші қаруы',
    author: 'Шерхан Мұртаза',
    language: 'kk',
    durationSec: QUIZ_DURATION_SEC,
    mcqCount: 10,
    openCount: 10,
    maxScore: QUIZ_MAX_SCORE,
    coverUrl: cover('2026-10'),
    birgeId: '2026-10',
    description: 'Дәрігердің жауапкершілігі мен адамға деген мейірімі туралы әңгіме бойынша тест.',
  }),
]);

export function isWorkId(value) {
  return /^[a-z0-9][a-z0-9-]{2,60}$/.test(String(value || ''));
}

export function isRunId(value) {
  return /^[A-Za-z0-9_-]{4,80}$/.test(String(value || ''));
}

export function maxScoreOf(questions = []) {
  return questions.reduce((sum, q) => sum + (q.type === 'mcq' ? MCQ_POINTS : openPoints(OPEN_MAX_POINTS)), 0);
}

export function percentOf(total, max = QUIZ_MAX_SCORE) {
  if (!max) return 0;
  return Math.round((Number(total) / max) * 1000) / 10;
}

// ---------- bank (validated on import) ----------
const clip = (value, max) => String(value ?? '')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
  .trim()
  .slice(0, max);

/**
 * Checks a question bank file. Returns { bank, errors }; bank is null when there
 * are errors. Reference answers may be empty: they are filled in and approved by
 * an administrator later, and open answers are not graded automatically before that.
 */
export function validateBank(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { bank: null, errors: ['not_an_object'] };
  if (raw.format !== BANK_FORMAT) errors.push('format');
  const work = raw.work || {};
  if (!isWorkId(work.id)) errors.push('work.id');
  const title = clip(work.title, 160);
  if (!title) errors.push('work.title');
  const questions = [];
  const ids = new Set();
  const list = Array.isArray(raw.questions) ? raw.questions : [];
  if (!list.length || list.length > 60) errors.push('questions.count');
  list.forEach((q, i) => {
    const where = `questions[${i}]`;
    const id = String(q?.id || '');
    if (!/^[a-z][a-z0-9_]{0,23}$/.test(id) || ids.has(id)) errors.push(`${where}.id`);
    ids.add(id);
    const prompt = clip(q?.prompt, 1000);
    if (!prompt) errors.push(`${where}.prompt`);
    const level = ['medium', 'hard', 'easy'].includes(q?.level) ? q.level : 'medium';
    const number = Number.isInteger(q?.number) ? q.number : i + 1;
    if (q?.type === 'mcq') {
      const options = (Array.isArray(q.options) ? q.options : []).map((o) => ({ id: String(o?.id || ''), text: clip(o?.text, 500) }));
      const optionIds = options.map((o) => o.id);
      if (options.length < 2 || options.length > 6 || new Set(optionIds).size !== options.length
        || options.some((o) => !/^[A-F]$/.test(o.id) || !o.text)) errors.push(`${where}.options`);
      if (!optionIds.includes(q.correct)) errors.push(`${where}.correct`);
      questions.push({ id, type: 'mcq', number, level, prompt, options, correct: String(q.correct || '') });
    } else if (q?.type === 'open') {
      const accepted = (Array.isArray(q.accepted) ? q.accepted : []).map((a) => clip(a, 600)).filter(Boolean).slice(0, 10);
      questions.push({
        id, type: 'open', number, level, prompt,
        reference: clip(q.reference, 2500), accepted, evidence: clip(q.evidence, 4000),
      });
    } else {
      errors.push(`${where}.type`);
    }
  });
  const rubric = raw.rubric && typeof raw.rubric === 'object' ? raw.rubric : {};
  const openRubric = {
    2: clip(rubric.open?.['2'], 600),
    1: clip(rubric.open?.['1'], 600),
    0: clip(rubric.open?.['0'], 600),
  };
  if (questions.some((q) => q.type === 'open') && (!openRubric[2] || !openRubric[1] || !openRubric[0])) errors.push('rubric.open');
  const openBands = (Array.isArray(rubric.openBands) ? rubric.openBands : [])
    .map((b) => ({ min: Number(b?.min), max: Number(b?.max), text: clip(b?.text, 200) }))
    .filter((b) => Number.isInteger(b.min) && Number.isInteger(b.max) && b.text);
  if (errors.length) return { bank: null, errors };
  return {
    bank: {
      format: BANK_FORMAT,
      work: {
        id: work.id,
        title,
        author: clip(work.author, 120),
        language: clip(work.language, 10) || 'kk',
      },
      rubric: { open: openRubric, openBands },
      questions,
    },
    errors: [],
  };
}

// Only what a participant may see while answering.
export function publicQuestions(questions = []) {
  return questions.map((q) => (q.type === 'mcq'
    ? { id: q.id, type: 'mcq', number: q.number, level: q.level, prompt: q.prompt, options: q.options.map((o) => ({ id: o.id, text: o.text })) }
    : { id: q.id, type: 'open', number: q.number, level: q.level, prompt: q.prompt, maxLength: OPEN_ANSWER_MAX }));
}

export function referencesComplete(questions = []) {
  return questions.filter((q) => q.type === 'open').every((q) => q.reference && q.reference.length >= 3);
}

// ---------- answers ----------
export function cleanOpenAnswer(value) {
  // Keeps line breaks; removes other control characters; enforces the shown limit.
  return String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n?/g, '\n')
    .slice(0, OPEN_ANSWER_MAX);
}

/**
 * Validates a patch { questionId: value } against the questions.
 * Returns { answers, error } — error is a code when something is wrong.
 */
export function sanitizeAnswerPatch(questions, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { answers: {}, error: 'bad_answers' };
  const byId = new Map(questions.map((q) => [q.id, q]));
  const answers = {};
  for (const [qid, value] of Object.entries(patch)) {
    const q = byId.get(qid);
    if (!q) return { answers: {}, error: 'unknown_question' };
    if (q.type === 'mcq') {
      const v = value === null || value === undefined ? '' : String(value);
      if (v && !q.options.some((o) => o.id === v)) return { answers: {}, error: 'bad_option' };
      answers[qid] = v;
    } else {
      if (typeof value !== 'string' && value !== null && value !== undefined) return { answers: {}, error: 'bad_answer' };
      if (String(value ?? '').length > OPEN_ANSWER_MAX) return { answers: {}, error: 'answer_too_long' };
      answers[qid] = cleanOpenAnswer(value);
    }
  }
  return { answers, error: null };
}

export function isAnswered(question, value) {
  if (question.type === 'mcq') return Boolean(value);
  return String(value || '').trim().length > 0;
}

export function answerProgress(questions, answers = {}) {
  const answered = questions.filter((q) => isAnswered(q, answers[q.id])).length;
  return { answered, total: questions.length, unanswered: questions.length - answered };
}

export function scoreMcq(questions, answers = {}) {
  const perQuestion = {};
  let score = 0;
  let max = 0;
  for (const q of questions) {
    if (q.type !== 'mcq') continue;
    max += MCQ_POINTS;
    const right = answers[q.id] === q.correct;
    perQuestion[q.id] = right;
    if (right) score += MCQ_POINTS;
  }
  return { score, max, perQuestion };
}

// ---------- open answers: Gemini result validation ----------
// Typical attempts to steer the grader from inside an answer (ru / kk / en).
const STEERING = /(?:ignore (?:all |the )?(?:previous|prior|above) (?:instructions|rules)|(?:give|award) me (?:\d|full|maximum|max)|(?:system|developer) prompt|игнорируй|забудь (?:все )?(?:правила|инструкции)|постав(?:ь|ьте)(?: мне)? (?:\d|максимум|все баллы|высший)|(?:маған|маган) (?:\d|ең жоғары|толық|максимум)|(?:\d|екі) ?балл? (?:қой|бер|қойыңыз|беріңіз)|(?:ережелерді|нұсқауларды) елеме|нұсқаулықты елеме)/iu;

export function looksLikeInstruction(text) {
  return STEERING.test(String(text || ''));
}

/**
 * Validates the structured answer of the model for the open questions sent.
 * raw: parsed JSON ({ results: [...] } or an array). expectedIds: ids sent.
 * Returns { ok, items, error }. Scores must be the integers 0, 1 or 2; every id
 * sent must come back exactly once and no other id may appear.
 */
export function parseGradingResult(raw, expectedIds) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.results) ? raw.results : null;
  if (!list) return { ok: false, items: {}, error: 'no_results' };
  const expected = new Set(expectedIds);
  const items = {};
  for (const r of list) {
    const qid = String(r?.questionId || '');
    if (!expected.has(qid)) return { ok: false, items: {}, error: 'unexpected_id' };
    if (items[qid]) return { ok: false, items: {}, error: 'duplicate_id' };
    if (!Number.isInteger(r.score) || r.score < 0 || r.score > OPEN_MAX_POINTS) return { ok: false, items: {}, error: 'bad_score' };
    if (typeof r.needsReview !== 'boolean') return { ok: false, items: {}, error: 'bad_needs_review' };
    items[qid] = {
      score: r.score,
      feedback: clip(r.feedback, 400),
      needsReview: r.needsReview,
      reviewReason: r.needsReview ? clip(r.reviewReason, 200) || 'model' : null,
    };
  }
  if (Object.keys(items).length !== expected.size) return { ok: false, items: {}, error: 'missing_id' };
  return { ok: true, items, error: null };
}

export function openBand(openScore, bands = []) {
  return bands.find((b) => openScore >= b.min && openScore <= b.max) || null;
}

// ---------- names ----------
export function cleanName(value) {
  return cleanPersonName(value, 40).replace(/\d/g, '').trim();
}

export function validName(value) {
  const s = cleanName(value);
  return s.length >= 2 && /\p{L}/u.test(s);
}

// Key used to notice a possible second attempt of the same person. Equal keys are
// not proof of identity (namesakes exist): they only trigger a confirmation.
export function nameKey(firstName, lastName) {
  const norm = (s) => cleanName(s).normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}]/gu, '');
  return `${norm(firstName)}_${norm(lastName)}`;
}

export function quizPublicName(firstName, lastName) {
  return publicShortName(cleanName(firstName), cleanName(lastName));
}

// ---------- time ----------
export function remainingMs(expiresAtMs, nowMs) {
  return Math.max(0, Number(expiresAtMs) - Number(nowMs));
}

export function formatClock(ms) {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------- rankings ----------
const collator = typeof Intl !== 'undefined' ? new Intl.Collator('kk') : null;
const cmpText = (a, b) => (collator ? collator.compare(String(a), String(b)) : String(a).localeCompare(String(b)));
const round2 = (n) => Math.round(n * 100) / 100;

// Standard competition ranking (1, 1, 3): equal values share a place. The order
// of rows with equal values is fixed by `tie` so it never jumps between updates.
export function rankBy(rows, value, tie) {
  const sorted = [...rows].sort((a, b) => (value(b) - value(a)) || tie(a, b));
  let prevValue = null;
  let prevRank = 0;
  return sorted.map((row, i) => {
    const v = value(row);
    const rank = prevValue !== null && v === prevValue ? prevRank : i + 1;
    prevValue = v;
    prevRank = rank;
    return { row, rank };
  });
}

// Attempts that count in the final rankings.
export function countsInRanking(attempt) {
  return attempt?.status === 'graded' && attempt.excluded !== true && attempt.duplicateReview !== 'pending';
}

export function boardEntry(a) {
  return {
    pid: a.publicId,
    name: a.publicName,
    classId: a.classId,
    className: a.className,
    shanyrakId: a.shanyrakId,
    shanyrakName: a.shanyrakName,
    mcq: a.mcqScore,
    open: a.openScore,
    total: a.totalScore,
    max: a.maxScore || QUIZ_MAX_SCORE,
    percent: percentOf(a.totalScore, a.maxScore || QUIZ_MAX_SCORE),
    durationSec: a.durationSec ?? null,
  };
}

// Score bins of the 10-point scale: [from, to), the last one also includes 10.
export const HISTOGRAM_BINS = Object.freeze([[0, 2], [2, 4], [4, 6], [6, 8], [8, 10]]);
export const inBin = (total, from, to) => total >= from && (total < to || (to === QUIZ_MAX_SCORE && total <= to));

/**
 * Builds the three rankings from the counted entries. Class and shanyrak totals are
 * always derived from the student entries, so replacing one entry (a manual
 * correction) changes every aggregate by exactly the difference and repeating the
 * same update changes nothing.
 */
export function buildBoard(entries, { maxScore = QUIZ_MAX_SCORE } = {}) {
  const tie = (a, b) => cmpText(a.name, b.name) || cmpText(a.pid, b.pid);
  const students = rankBy(entries, (e) => e.total, tie).map(({ row, rank }) => ({ ...row, rank }));

  const group = (keyOf, init) => {
    const map = new Map();
    for (const e of entries) {
      const key = keyOf(e);
      if (!key) continue;
      const g = map.get(key) || init(e);
      g.participants += 1;
      g.sum += e.total;
      g.mcqSum += e.mcq;
      g.openSum += e.open;
      g.classIds.add(e.classId);
      map.set(key, g);
    }
    return [...map.values()].map(({ classIds, ...g }) => ({
      ...g,
      classes: classIds.size,
      avg: round2(g.sum / g.participants),
      avgPercent: percentOf(g.sum / g.participants, maxScore),
    }));
  };
  const withRanks = (rows, tie2) => {
    const bySum = new Map(rankBy(rows, (r) => r.sum, tie2).map(({ row, rank }) => [row.id, rank]));
    const byAvg = new Map(rankBy(rows, (r) => r.avg, tie2).map(({ row, rank }) => [row.id, rank]));
    return rows
      .map((r) => ({ ...r, rankSum: bySum.get(r.id), rankAvg: byAvg.get(r.id) }))
      .sort((a, b) => (a.rankSum - b.rankSum) || tie2(a, b));
  };

  const classes = withRanks(
    group((e) => e.classId, (e) => ({ id: e.classId, name: e.className, shanyrakId: e.shanyrakId, shanyrakName: e.shanyrakName, participants: 0, sum: 0, mcqSum: 0, openSum: 0, classIds: new Set() })),
    (a, b) => compareClassNames(a.name, b.name),
  ).map(({ classes: _c, ...c }) => c);  
  const shanyraks = withRanks(
    group((e) => e.shanyrakId, (e) => ({ id: e.shanyrakId, name: e.shanyrakName, participants: 0, sum: 0, mcqSum: 0, openSum: 0, classIds: new Set() })),
    (a, b) => cmpText(a.name, b.name),
  );
  const histogram = HISTOGRAM_BINS.map(([from, to]) => ({
    from, to, count: entries.filter((e) => inBin(e.total, from, to)).length,
  }));
  const sum = entries.reduce((s, e) => s + e.total, 0);
  return {
    students,
    classes,
    shanyraks,
    histogram,
    totals: {
      participants: entries.length,
      sum,
      avg: entries.length ? round2(sum / entries.length) : 0,
      avgPercent: entries.length ? percentOf(sum / entries.length, maxScore) : 0,
    },
  };
}

// Replaces (or removes, with entry = null) the row of one attempt and rebuilds.
export function upsertBoard(board, pid, entry, opts) {
  const entries = (board?.students || []).filter((s) => s.pid !== pid).map(({ rank: _r, ...e }) => e);  
  if (entry) entries.push(entry);
  return buildBoard(entries, opts);
}
