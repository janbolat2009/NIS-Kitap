import { db, adminConfigured } from '../admin.js';
import { audit } from '../audit.js';
import { hundredEntry } from '../catalog.js';
import { getSchool } from '../settings.js';
import { fail, id, int, oneOf, str } from '../http.js';
import { schoolDay } from '../../../src/lib/schoolCalendar.js';
import { publishedDescriptions, reviewNotes } from '../data/hundredDescriptions.js';

const LANGUAGES = ['kz', 'ru', 'en'];
const entries = () => db().collection('hundred_descriptions');

function bookId(value) {
  const entry = hundredEntry(id(value, 'hundredId'));
  if (!entry || entry.isActive === false) fail(404, 'unknown_book');
  return entry.id;
}

function effective(id, stored) {
  return stored?.published || publishedDescriptions[id] || null;
}

export function normalizeDescription(value) {
  const language = oneOf(value.language, LANGUAGES, 'language');
  const text = {};
  for (const locale of LANGUAGES) {
    const content = value.text?.[locale];
    if (typeof content === 'string' && content.trim()) text[locale] = str(content, { min: 35, max: 900, field: 'description' });
  }
  if (!text[language]) fail(400, 'description_language_required');
  const source = str(value.source, { required: true, min: 3, max: 220, field: 'source' });
  const link = str(value.url, { max: 500, field: 'url' });
  if (link) {
    try {
      const url = new URL(link);
      if (url.protocol !== 'https:' || url.username || url.password) fail(400, 'description_bad_url');
    } catch {
      fail(400, 'description_bad_url');
    }
  }
  return { language, text, source, url: link };
}

export async function publicHundredDescription(value, locale) {
  const id = bookId(value);
  const stored = adminConfigured() ? (await entries().doc(id).get()).data() : null;
  const current = effective(id, stored);
  if (!current) return null;
  const language = LANGUAGES.includes(locale) && current.text[locale] ? locale : current.language;
  return { language, text: current.text[language], source: current.source, url: current.url, reviewedAt: current.reviewedAt };
}

function editorView(id, stored) {
  const published = effective(id, stored);
  return {
    revision: stored?.revision || 0,
    state: stored?.state || (published ? 'published' : reviewNotes[id] ? 'draft' : 'missing'),
    draft: stored?.draft || null, published,
    note: reviewNotes[id] || '',
  };
}

export async function getHundredDescription(value) {
  const id = bookId(value);
  return editorView(id, (await entries().doc(id).get()).data());
}

export async function editHundredDescription(actor, value, body) {
  const key = bookId(value);
  const action = oneOf(body.action, ['save', 'verify', 'publish'], 'action');
  const revision = int(body.revision, { min: 0, max: 1_000_000, field: 'revision' });
  const draft = action === 'save' ? normalizeDescription(body) : null;
  const reviewedAt = action === 'verify' ? schoolDay(Date.now(), (await getSchool()).utcOffset) : '';
  const ref = entries().doc(key);
  return db().runTransaction(async (tx) => {
    const saved = (await tx.get(ref)).data() || {};
    if ((saved.revision || 0) !== revision) fail(409, 'description_revision_changed');
    const next = { ...saved, revision: revision + 1, updatedAt: new Date().toISOString() };
    if (action === 'save') Object.assign(next, { draft, state: 'draft' });
    if (action === 'verify') {
      if (saved.state !== 'draft' || !saved.draft) fail(409, 'bad_transition');
      Object.assign(next, { state: 'verified', draft: { ...saved.draft, reviewedAt } });
    }
    if (action === 'publish') {
      if (saved.state !== 'verified' || !saved.draft?.reviewedAt) fail(409, 'bad_transition');
      Object.assign(next, { state: 'published', published: saved.draft, draft: null });
    }
    tx.set(ref, next);
    audit(tx, actor, `hundred_description_${action}`, 'hundred_descriptions', key,
      { state: editorView(key, saved).state, revision }, { state: next.state, revision: next.revision });
    return editorView(key, next);
  });
}
