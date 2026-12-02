import { db } from '../admin.js';
import { audit } from '../audit.js';
import { resolveTrackable } from '../catalog.js';
import { fail, id, oneOf, str } from '../http.js';

export const INTERVIEW_LANGUAGES = ['kz', 'ru', 'en'];
export const RUBRIC_VERSION = '1';
const KINDS = ['fact', 'understanding', 'interpretation'];
const TOPICS = ['characters', 'events', 'causality', 'ending', 'themes'];
const banks = () => db().collection('reading_interview_materials');

export function interviewBook(hundredId) {
  const book = resolveTrackable('', id(hundredId, 'hundredId'));
  if (!book?.isHundred) fail(404, 'unknown_book');
  return book;
}

export async function interviewMaterial(book, tx) {
  if (!book?.isHundred) return null;
  const ref = banks().doc(book.hundredId);
  const bank = (await (tx ? tx.get(ref) : ref.get())).data();
  return bank?.approved && bank.bookId === book.bookId && bank.rubricVersion === RUBRIC_VERSION ? bank : null;
}

function stringList(values, field, min, max, length) {
  if (!Array.isArray(values) || values.length < min || values.length > max) fail(400, 'bad_value', { field });
  return values.map((value) => {
    if (typeof value !== 'string') fail(400, 'bad_value', { field });
    return str(value, { min: 3, max: length, field });
  });
}

export function normalizeMaterial(body) {
  const language = oneOf(body.language, INTERVIEW_LANGUAGES, 'language');
  const sources = stringList(body.sources, 'sources', 1, 8, 350);
  if (!Array.isArray(body.questions) || body.questions.length < 6 || body.questions.length > 24) fail(400, 'bad_value', { field: 'questions' });
  const questions = body.questions.map((q, index) => {
    if (!q || typeof q !== 'object' || typeof q.source !== 'string') fail(400, 'bad_value', { field: 'questions' });
    const prompts = {};
    for (const lang of INTERVIEW_LANGUAGES) {
      if (typeof q.prompts?.[lang] === 'string' && q.prompts[lang].trim()) {
        prompts[lang] = str(q.prompts[lang], { min: 8, max: 350, field: 'prompt' });
      }
    }
    if (!prompts[language]) fail(400, 'bad_value', { field: 'prompts' });
    const criteria = stringList(q.criteria, 'criteria', 2, 2, 280);
    if (criteria[0].toLowerCase() === criteria[1].toLowerCase()) fail(400, 'bad_value', { field: 'criteria' });
    return {
      id: String(index + 1),
      kind: oneOf(q.kind, KINDS, 'kind'),
      topic: oneOf(q.topic, TOPICS, 'topic'),
      prompts,
      criteria,
      acceptedAnswers: stringList(q.acceptedAnswers, 'acceptedAnswers', 1, 5, 400),
      source: str(q.source, { min: 3, max: 250, field: 'source' }),
    };
  });
  const count = (kind) => questions.filter((q) => q.kind === kind).length;
  if (count('fact') < 3 || count('understanding') < 2 || count('interpretation') < 1
      || new Set(questions.filter((q) => q.kind === 'fact').map((q) => q.topic)).size < 2
      || new Set(questions.map((q) => q.prompts[language].toLowerCase())).size !== questions.length) {
    fail(400, 'invalid_interview_bank');
  }
  return { language, sources, questions, rubricVersion: RUBRIC_VERSION };
}

export async function getMaterial(hundredId) {
  const book = interviewBook(hundredId);
  return (await banks().doc(book.hundredId).get()).data() || null;
}

export async function saveMaterial(actor, hundredId, body, modelAvailable) {
  const book = interviewBook(hundredId);
  const material = normalizeMaterial(body);
  const approved = body.approved === true;
  if (approved && !modelAvailable) fail(409, 'interview_unavailable');
  const ref = banks().doc(book.hundredId);
  return db().runTransaction(async (tx) => {
    const before = (await tx.get(ref)).data() || {};
    if ((body.version || 0) !== (before.version || 0)) fail(409, 'interview_turn');
    // A published bank stays required while its approved replacement is prepared.
    if (!approved && before.approved) fail(409, 'interview_bank_active');
    const next = {
      ...material, bookId: book.bookId, hundredId: book.hundredId, approved, version: (before.version || 0) + 1,
      approvedBy: approved ? actor.uid : '', approvedAt: approved ? new Date().toISOString() : '',
    };
    tx.set(ref, next);
    audit(tx, actor, 'reading_interview_material_saved', 'reading_interview_materials', ref.id,
      { version: before.version || 0 }, { version: next.version, approved });
    return next;
  });
}
