// «NIS-пен бірге оқиық» — server side of the project.
//
// birge_books/{id}               program: year, month, book, links (librarian edits)
// birge_settings/project         page texts, goals, rules, team, archived years
// birge_records/{uid}__{bookId}  one record per student and book (see src/lib/birge.js)
// birge_participants/{uid}       first time a student joined (for public counts)
//
// Every write goes through here (Admin SDK); browsers never write these
// collections and the Firestore rules deny them by default. Eligibility (grades 7–9,
// Kazakh books only) is checked here, not only in the UI. Lending of books that are
// in the school fund goes through the existing reservations/inventory code, so the
// fund counters stay correct and a book is never handed out twice.
import { db } from '../admin.js';
import { fail, str, int, oneOf, bool, id as idParam } from '../http.js';
import { audit } from '../audit.js';
import { assertNotSelf } from '../auth.js';
import { rateLimit } from '../rateLimit.js';
import { getSchool } from '../settings.js';
import { catalogBook, hundredEntry } from '../catalog.js';
import { issue, returnBook, directIssue } from './loans.js';
import { auditLog } from './staff.js';
import { OFFICIAL_PROGRAM, DEFAULT_PROJECT, OFFICIAL_SOURCES } from '../../../src/lib/birgeOfficial.js';
import {
  PROJECT_ID, ELIGIBLE_GRADES, eligibility, applyReading, applyLoan, recordId, trackBookId, isKazakh, personalSummary,
} from '../../../src/lib/birge.js';

const coll = (name) => db().collection(name);
const BOOKS = 'birge_books';
const RECORDS = 'birge_records';
const PARTICIPANTS = 'birge_participants';
const projectRef = () => coll('birge_settings').doc('project');

// ---------- program ----------
function shapeBook(raw) {
  const b = { ...raw };
  const cat = b.catalogBookId ? catalogBook(b.catalogBookId) : null;
  return {
    id: b.id,
    year: Number(b.year) || 0,
    month: Number(b.month) || 0,
    title: String(b.title || ''),
    author: String(b.author || ''),
    language: b.language || 'Қазақ',
    grades: Array.isArray(b.grades) ? b.grades.map(Number).filter((g) => ELIGIBLE_GRADES.includes(g)) : [],
    description: String(b.description || ''),
    coverUrl: String(b.coverUrl || ''),
    readUrl: String(b.readUrl || ''),
    officialUrl: String(b.officialUrl || ''),
    catalogBookId: cat ? cat.bookId : '',
    catalogTitle: cat ? cat.title : '',
    hundredId: b.hundredId && hundredEntry(b.hundredId) ? b.hundredId : '',
    inCatalog: Boolean(cat),
    copies: cat ? cat.copies : 0,
    hidden: b.hidden === true,
    source: b.source || 'library',
    bookId: trackBookId({ ...b, catalogBookId: cat ? cat.bookId : '' }),
    updatedAt: b.updatedAt || '',
  };
}

const sortBooks = (a, b) => a.year - b.year || a.month - b.month || a.title.localeCompare(b.title);

/** Program books. Until a librarian saves anything, the official list is used. */
export async function loadBooks({ includeHidden = false } = {}) {
  const snap = await coll(BOOKS).get();
  const raw = snap.empty ? OFFICIAL_PROGRAM : snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  return raw.map(shapeBook).filter((b) => includeHidden || !b.hidden).sort(sortBooks);
}

export async function loadProject() {
  const snap = await projectRef().get();
  const saved = snap.exists ? snap.data() : {};
  return {
    title: DEFAULT_PROJECT.title,
    description: { ...DEFAULT_PROJECT.description, ...(saved.description || {}) },
    goals: { ...DEFAULT_PROJECT.goals, ...(saved.goals || {}) },
    rules: { ...DEFAULT_PROJECT.rules, ...(saved.rules || {}) },
    team: Array.isArray(saved.team) ? saved.team : DEFAULT_PROJECT.team,
    archivedYears: Array.isArray(saved.archivedYears) ? saved.archivedYears.map(Number) : [],
    updatedAt: saved.updatedAt || '',
  };
}

async function countOf(query) {
  try {
    const snap = await query.count().get();
    return snap.data().count;
  } catch {
    return null;
  }
}

// Public page: program, texts and counts only — no names, no individual data.
export async function publicProgram() {
  const [books, project] = await Promise.all([loadBooks(), loadProject()]);
  const finishedQ = coll(RECORDS).where('readingStatus', '==', 'finished');
  const [participants, finished, reading, ...byGrade] = await Promise.all([
    countOf(coll(PARTICIPANTS)),
    countOf(finishedQ),
    countOf(coll(RECORDS).where('readingStatus', '==', 'reading')),
    ...ELIGIBLE_GRADES.map((g) => countOf(finishedQ.where('grade', '==', g))),
  ]);
  return {
    project,
    books,
    years: [...new Set(books.map((b) => b.year))].sort((a, b) => b - a),
    sources: OFFICIAL_SOURCES,
    stats: {
      participants,
      finished,
      reading,
      finishedByGrade: ELIGIBLE_GRADES.map((g, i) => ({ grade: g, value: byGrade[i] })),
    },
  };
}

// ---------- student ----------
async function profileOf(uid) {
  const snap = await coll('profiles').doc(uid).get();
  return snap.exists ? snap.data() : null;
}

function snapshotFields(profile) {
  return {
    classId: profile?.classId || '',
    className: profile?.className || '',
    grade: Number(profile?.grade) || null,
    shanyrakId: profile?.shanyrakId || '',
    shanyrakName: profile?.shanyrakName || '',
    academicYear: profile?.academicYear || '',
  };
}

function baseRecord(uid, profile, book, now) {
  return {
    projectId: PROJECT_ID,
    uid,
    bookId: book.bookId,
    programBookId: book.id,
    bookTitle: book.title,
    bookAuthor: book.author,
    programYear: book.year,
    programMonth: book.month,
    readingStatus: '',
    loanStatus: 'none',
    loans: [],
    history: [],
    createdAt: now,
    ...snapshotFields(profile),
  };
}

export async function myProgram(actor) {
  const [school, profile, books, project, snap] = await Promise.all([
    getSchool(), profileOf(actor.uid), loadBooks(), loadProject(), coll(RECORDS).where('uid', '==', actor.uid).get(),
  ]);
  const records = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  // Progress is measured against the programs that are still running, not the archive.
  const active = books.filter((b) => !project.archivedYears.includes(b.year));
  return {
    eligibility: eligibility(actor.role, profile, school),
    className: profile?.className || '',
    shanyrakName: profile?.shanyrakName || '',
    records,
    summary: personalSummary(records, active),
  };
}

async function programBook(bookId) {
  const books = await loadBooks();
  const book = books.find((b) => b.bookId === bookId);
  if (!book) fail(404, 'unknown_book');
  if (!isKazakh(book.language)) fail(409, 'not_kazakh');
  return book;
}

export async function setMyStatus(actor, body) {
  const bookId = idParam(str(body.bookId, { max: 80, required: true, field: 'bookId' }), 'bookId');
  const status = oneOf(body.status, ['planned', 'reading', 'finished', 'none'], 'status');
  await rateLimit(`birge_${actor.uid}`, { limit: 120, windowSec: 3600 });
  const [school, profile, book, project] = await Promise.all([getSchool(), profileOf(actor.uid), programBook(bookId), loadProject()]);
  const elig = eligibility(actor.role, profile, school);
  if (!elig.eligible) fail(403, 'not_eligible', { reason: elig.reason });
  if (project.archivedYears.includes(book.year)) fail(409, 'program_archived');

  const ref = coll(RECORDS).doc(recordId(actor.uid, book.bookId));
  const partRef = coll(PARTICIPANTS).doc(actor.uid);
  const now = new Date().toISOString();
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const part = await tx.get(partRef);
    const cur = snap.exists ? snap.data() : null;
    if (status === 'none') {
      if (!cur) return { id: ref.id, readingStatus: '' };
      if ((cur.loans || []).length) fail(409, 'has_loans');
      if (cur.readingStatus === 'finished') fail(409, 'finished_locked');
      tx.delete(ref);
      return { id: ref.id, readingStatus: '' };
    }
    const base = cur || baseRecord(actor.uid, profile, book, now);
    const next = applyReading(base, status, { actor, at: now });
    if (!next) return { id: ref.id, ...cur, unchanged: true };
    const doc = { ...next, ...snapshotFields(profile) };
    tx.set(ref, doc);
    if (!part.exists) tx.set(partRef, { uid: actor.uid, firstAt: now, grade: elig.grade });
    return { id: ref.id, ...doc };
  });
}

// ---------- lending ----------
// Called by the library desk (loans.js) after a book of the fund was handed over
// or taken back, and by the project's own loan action. Idempotent per reservation.
export async function syncBirgeLoan(reservation, action, actor) {
  try {
    if (!reservation?.uid || !reservation?.bookId) return null;
    const books = await loadBooks();
    const book = books.find((b) => b.catalogBookId && b.catalogBookId === reservation.bookId);
    if (!book) return null;
    const [school, profile] = await Promise.all([getSchool(), profileOf(reservation.uid)]);
    if (!eligibility('student', profile, school).eligible) return null;
    const ref = coll(RECORDS).doc(recordId(reservation.uid, book.bookId));
    const partRef = coll(PARTICIPANTS).doc(reservation.uid);
    const now = new Date().toISOString();
    return await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const part = await tx.get(partRef);
      const cur = snap.exists ? snap.data() : baseRecord(reservation.uid, profile, book, now);
      let next;
      try {
        next = applyLoan(cur, action, { actor, at: now, reservationId: reservation.id || '' });
      } catch {
        return null; // already issued / not issued: the record already says so
      }
      if (!next) return null;
      tx.set(ref, { ...next, ...snapshotFields(profile) });
      if (!part.exists) tx.set(partRef, { uid: reservation.uid, firstAt: now, grade: Number(profile.grade) || null });
      return next;
    });
  } catch (err) {
    console.error('[birge] loan sync failed', err?.message || err);
    return null;
  }
}

async function openReservation(uid, bookId, statuses) {
  const snap = await coll('reservations').where('uid', '==', uid).where('bookId', '==', bookId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).find((r) => statuses.includes(r.status)) || null;
}

/** Librarian confirms that a student got or returned a program book. */
export async function staffLoan(actor, body) {
  const uid = idParam(body.uid, 'uid');
  assertNotSelf(actor, uid);
  const action = oneOf(body.action, ['issue', 'return'], 'action');
  const note = str(body.note, { max: 300, field: 'note' });
  const book = await programBook(idParam(str(body.bookId, { max: 80, required: true, field: 'bookId' }), 'bookId'));
  const [school, profile] = await Promise.all([getSchool(), profileOf(uid)]);
  if (!profile) fail(404, 'student_not_found');
  const elig = eligibility('student', profile, school);
  if (!elig.eligible) fail(409, 'not_eligible', { reason: elig.reason });

  // A book of the fund: the reservation system moves the copy and the counters,
  // and syncBirgeLoan writes the project record.
  if (book.inCatalog) {
    const ref = coll(RECORDS).doc(recordId(uid, book.bookId));
    if (action === 'issue') {
      const cur = await ref.get();
      const loans = cur.exists ? cur.data().loans || [] : [];
      if (loans.length && !loans[loans.length - 1].returnedAt) fail(409, 'already_issued');
      const open = await openReservation(uid, book.catalogBookId, ['requested', 'ready', 'active']);
      const res = open
        ? await issue(actor, open.id, { note })
        : await directIssue(actor, { bookId: book.catalogBookId, email: profile.email });
      await syncBirgeLoan(res, 'issue', actor);
    } else {
      const open = await openReservation(uid, book.catalogBookId, ['issued']);
      if (open) {
        const res = await returnBook(actor, open.id, { note });
        await syncBirgeLoan(res, 'return', actor);
      } else {
        await recordOnlyLoan(actor, uid, profile, book, 'return', note);
      }
    }
    const snap = await ref.get();
    return { id: ref.id, ...(snap.exists ? snap.data() : {}) };
  }
  return recordOnlyLoan(actor, uid, profile, book, action, note);
}

// A book that is not in the school fund: only the project record changes.
async function recordOnlyLoan(actor, uid, profile, book, action, note) {
  const ref = coll(RECORDS).doc(recordId(uid, book.bookId));
  const partRef = coll(PARTICIPANTS).doc(uid);
  const now = new Date().toISOString();
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const part = await tx.get(partRef);
    const cur = snap.exists ? snap.data() : baseRecord(uid, profile, book, now);
    let next;
    try {
      next = applyLoan(cur, action, { actor, at: now, note });
    } catch (err) {
      fail(409, err.code || 'bad_transition');
    }
    const doc = { ...next, ...snapshotFields(profile) };
    tx.set(ref, doc);
    if (!part.exists) tx.set(partRef, { uid, firstAt: now, grade: Number(profile.grade) || null });
    audit(tx, actor, `birge_loan_${action}`, RECORDS, ref.id, { loanStatus: cur.loanStatus || 'none' }, { loanStatus: doc.loanStatus }, note);
    return { id: ref.id, ...doc };
  });
}

// ---------- corrections ----------
const dateOrNull = (value, field) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const s = str(value, { max: 30, field });
  const d = new Date(s.length === 10 ? `${s}T12:00:00.000Z` : s);
  if (Number.isNaN(d.getTime())) fail(400, 'bad_date', { field });
  if (d.getTime() > Date.now() + 24 * 3600 * 1000) fail(400, 'date_in_future', { field });
  return d.toISOString();
};

/** Librarian fixes a wrong record (with a reason, kept in the audit log). */
export async function fixRecord(actor, id, body) {
  const ref = coll(RECORDS).doc(idParam(id, 'recordId'));
  const reason = str(body.reason, { min: 3, max: 300, required: true, field: 'reason' });
  const status = body.readingStatus === undefined || body.readingStatus === '' ? undefined : oneOf(body.readingStatus, ['planned', 'reading', 'finished'], 'readingStatus');
  const startedAt = dateOrNull(body.startedAt, 'startedAt');
  const finishedAt = dateOrNull(body.finishedAt, 'finishedAt');
  const dropOpenLoan = bool(body.dropOpenLoan);
  const remove = bool(body.remove);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) fail(404, 'not_found');
    const cur = snap.data();
    assertNotSelf(actor, cur.uid);
    const now = new Date().toISOString();
    const before = { readingStatus: cur.readingStatus, startedAt: cur.startedAt || null, finishedAt: cur.finishedAt || null, loanStatus: cur.loanStatus, loans: (cur.loans || []).length };
    if (remove) {
      if ((cur.loans || []).some((l) => l.reservationId && !l.returnedAt)) fail(409, 'open_fund_loan');
      tx.delete(ref);
      audit(tx, actor, 'birge_record_removed', RECORDS, ref.id, before, null, reason);
      return { id: ref.id, removed: true };
    }
    const next = { ...cur, updatedAt: now };
    if (status) next.readingStatus = status;
    if (startedAt !== undefined) next.startedAt = startedAt;
    if (finishedAt !== undefined) next.finishedAt = finishedAt;
    if (next.readingStatus === 'finished' && !next.finishedAt) next.finishedAt = now;
    if (next.readingStatus !== 'finished') next.finishedAt = null;
    if (dropOpenLoan) {
      const loans = [...(cur.loans || [])];
      const last = loans[loans.length - 1];
      if (!last || last.returnedAt) fail(409, 'not_issued');
      // A copy of the fund must be taken back on the desk, so the counters stay right.
      if (last.reservationId) fail(409, 'open_fund_loan');
      loans.pop();
      const prev = loans[loans.length - 1];
      Object.assign(next, {
        loans,
        loanStatus: prev ? (prev.returnedAt ? 'returned' : 'issued') : 'none',
        receivedAt: prev?.issuedAt || null,
        returnedAt: prev?.returnedAt || null,
      });
    }
    next.history = [...(cur.history || []).slice(-39), { type: 'corrected', at: now, by: actor.uid, role: actor.role, note: reason }];
    tx.set(ref, next);
    audit(tx, actor, 'birge_record_corrected', RECORDS, ref.id, before,
      { readingStatus: next.readingStatus, startedAt: next.startedAt || null, finishedAt: next.finishedAt || null, loanStatus: next.loanStatus, loans: (next.loans || []).length }, reason);
    return { id: ref.id, ...next };
  });
}

// ---------- program management ----------
const httpsUrl = (value, field) => {
  const s = str(value, { max: 700, field });
  if (s && !/^https:\/\/[^\s"'<>]+$/i.test(s)) fail(400, 'bad_url', { field });
  return s;
};

// Writes the official list once, so that editing one book never hides the others.
async function seedIfEmpty(actor) {
  const snap = await coll(BOOKS).limit(1).get();
  if (!snap.empty) return 0;
  const batch = db().batch();
  const now = new Date().toISOString();
  for (const b of OFFICIAL_PROGRAM) batch.set(coll(BOOKS).doc(b.id), { ...b, createdAt: now, updatedAt: now, updatedBy: actor.uid });
  audit(batch, actor, 'birge_program_seeded', BOOKS, 'official', null, { books: OFFICIAL_PROGRAM.length });
  await batch.commit();
  return OFFICIAL_PROGRAM.length;
}

export async function importOfficial(actor, body) {
  const apply = bool(body.apply);
  const snap = await coll(BOOKS).get();
  const have = new Set(snap.docs.map((d) => d.id));
  const missing = OFFICIAL_PROGRAM.filter((b) => !have.has(b.id));
  if (!apply) return { dryRun: true, missing: missing.length, existing: OFFICIAL_PROGRAM.length - missing.length };
  const batch = db().batch();
  const now = new Date().toISOString();
  for (const b of missing) batch.set(coll(BOOKS).doc(b.id), { ...b, createdAt: now, updatedAt: now, updatedBy: actor.uid });
  audit(batch, actor, 'birge_program_imported', BOOKS, 'official', null, { added: missing.map((b) => b.id) });
  await batch.commit();
  return { dryRun: false, added: missing.length };
}

export async function saveBook(actor, body) {
  const isNew = !body.id;
  const id = isNew ? `lib_${Date.now().toString(36)}` : idParam(body.id, 'id');
  const language = str(body.language, { max: 30, field: 'language' }) || 'Қазақ';
  if (!isKazakh(language)) fail(400, 'not_kazakh');
  const catalogBookId = str(body.catalogBookId, { max: 60, field: 'catalogBookId' });
  if (catalogBookId && !catalogBook(catalogBookId)) fail(400, 'unknown_catalog_book');
  const hundredId = str(body.hundredId, { max: 20, field: 'hundredId' });
  if (hundredId && !hundredEntry(hundredId)) fail(400, 'unknown_hundred_book');
  const grades = Array.isArray(body.grades) ? [...new Set(body.grades.map(Number))] : [];
  if (grades.some((g) => !ELIGIBLE_GRADES.includes(g))) fail(400, 'bad_value', { field: 'grades' });
  const data = {
    year: int(body.year, { min: 2020, max: 2100, field: 'year' }),
    month: int(body.month, { min: 1, max: 12, field: 'month' }),
    title: str(body.title, { min: 1, max: 200, required: true, field: 'title' }),
    author: str(body.author, { min: 1, max: 120, required: true, field: 'author' }),
    language: 'Қазақ',
    grades: grades.sort((a, b) => a - b),
    description: str(body.description, { max: 800, field: 'description' }),
    coverUrl: httpsUrl(body.coverUrl, 'coverUrl'),
    readUrl: httpsUrl(body.readUrl, 'readUrl'),
    officialUrl: httpsUrl(body.officialUrl, 'officialUrl'),
    catalogBookId,
    hundredId,
    hidden: bool(body.hidden),
  };
  await seedIfEmpty(actor);
  const all = await loadBooks({ includeHidden: true });
  const trackId = trackBookId({ id, ...data });
  if (!data.hidden && all.some((b) => b.id !== id && b.bookId === trackId && b.year === data.year && !b.hidden)) fail(409, 'duplicate_book');
  const ref = coll(BOOKS).doc(id);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!isNew && !snap.exists) fail(404, 'not_found');
    const before = snap.exists ? snap.data() : null;
    const now = new Date().toISOString();
    const doc = { ...(before || { source: 'library', createdAt: now }), ...data, updatedAt: now, updatedBy: actor.uid };
    tx.set(ref, doc);
    audit(tx, actor, isNew ? 'birge_book_added' : 'birge_book_updated', BOOKS, id,
      before ? { title: before.title, year: before.year, month: before.month, hidden: before.hidden === true } : null,
      { title: doc.title, year: doc.year, month: doc.month, hidden: doc.hidden });
    return shapeBook({ ...doc, id });
  });
}

const textList = (value, field) => {
  const list = Array.isArray(value) ? value : [];
  if (list.length > 12) fail(400, 'too_long', { field });
  return list.map((s) => str(s, { max: 300, field })).filter(Boolean);
};

export async function saveProject(actor, body) {
  const before = await loadProject();
  const locales = ['kz', 'ru', 'en'];
  const pick = (obj, fn) => Object.fromEntries(locales.map((l) => [l, fn((obj || {})[l])]));
  const teamRaw = Array.isArray(body.team) ? body.team : before.team;
  if (teamRaw.length > 12) fail(400, 'too_long', { field: 'team' });
  const next = {
    description: body.description ? pick(body.description, (v) => str(v, { max: 1500, field: 'description' })) : before.description,
    goals: body.goals ? pick(body.goals, (v) => textList(v, 'goals')) : before.goals,
    rules: body.rules ? pick(body.rules, (v) => textList(v, 'rules')) : before.rules,
    team: teamRaw.map((m) => ({ name: str(m?.name, { min: 1, max: 60, required: true, field: 'team.name' }), role: str(m?.role, { max: 80, field: 'team.role' }) })),
    archivedYears: Array.isArray(body.archivedYears)
      ? [...new Set(body.archivedYears.map((y) => int(y, { min: 2020, max: 2100, field: 'archivedYears' })))].sort()
      : before.archivedYears,
  };
  const now = new Date().toISOString();
  const batch = db().batch();
  batch.set(projectRef(), { ...next, updatedAt: now, updatedBy: actor.uid }, { merge: true });
  audit(batch, actor, 'birge_project_updated', 'birge_settings', 'project',
    { team: before.team, archivedYears: before.archivedYears }, { team: next.team, archivedYears: next.archivedYears });
  await batch.commit();
  return { ...before, ...next, updatedAt: now };
}

// ---------- staff data ----------
const nameOf = (p) => [p.lastName, p.firstName].filter(Boolean).join(' ') || p.email || '';

/**
 * Raw data for the dashboard: program, students of grades 7–9 of the current year
 * and every project record. The browser filters and counts with computeStats(), so
 * changing a filter does not cost new Firestore reads.
 */
export async function staffData() {
  const school = await getSchool();
  const [books, project, profSnap, recSnap] = await Promise.all([
    loadBooks({ includeHidden: true }),
    loadProject(),
    coll('profiles').where('academicYear', '==', school.currentAcademicYear).get(),
    coll(RECORDS).get(),
  ]);
  const students = [];
  const seen = new Set();
  for (const d of profSnap.docs) {
    const p = d.data();
    const grade = Number(p.grade) || 0;
    if (!ELIGIBLE_GRADES.includes(grade) || !p.className) continue;
    seen.add(d.id);
    students.push({ uid: d.id, name: nameOf(p), email: p.email || '', className: p.className, grade, shanyrakId: p.shanyrakId || '', shanyrakName: p.shanyrakName || '', current: true });
  }
  const records = recSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  // Students who took part before but are no longer in grades 7–9 this year: kept
  // with the class they had then, so past programs keep their numbers.
  const missing = [...new Set(records.map((r) => r.uid).filter((uid) => !seen.has(uid)))];
  for (let i = 0; i < missing.length; i += 30) {
    const chunk = missing.slice(i, i + 30);
    const snap = await coll('profiles').where('uid', 'in', chunk).get();
    const found = new Map(snap.docs.map((d) => [d.id, d.data()]));
    for (const uid of chunk) {
      const p = found.get(uid) || {};
      const last = records.filter((r) => r.uid === uid).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0] || {};
      students.push({
        uid, name: nameOf(p) || uid, email: p.email || '', className: last.className || '', grade: Number(last.grade) || 0,
        shanyrakId: last.shanyrakId || '', shanyrakName: last.shanyrakName || '', current: false,
      });
    }
  }
  return { school: { currentAcademicYear: school.currentAcademicYear }, project, books, students, records, generatedAt: new Date().toISOString() };
}

export async function birgeAudit() {
  return auditLog({ action: 'birge_', limit: 500 });
}
