// «NIS-пен бірге оқиық» — shared rules and statistics.
// Used by the server (api/_lib/domain/birge.js), the pages and the unit tests, so
// eligibility, status changes and every number on the dashboards follow one code.
//
// One record per student and book: birge_records/{uid}__{bookId}
//   readingStatus  planned | reading | finished      — the student's own mark
//   loanStatus     none | issued | returned           — confirmed by a librarian
//   loans[]        { issuedAt, returnedAt, reservationId } — every hand-over
// Reading and lending are separate fields: a book can be read and not returned.

export const PROJECT_ID = 'nis_birge';
export const ELIGIBLE_GRADES = [7, 8, 9];
export const READING_STATUSES = ['planned', 'reading', 'finished'];
export const LOAN_STATUSES = ['none', 'issued', 'returned'];
export const MAX_LOANS = 30;
export const MAX_HISTORY = 40;

export const MONTH_NAMES = {
  kz: ['Қаңтар', 'Ақпан', 'Наурыз', 'Сәуір', 'Мамыр', 'Маусым', 'Шілде', 'Тамыз', 'Қыркүйек', 'Қазан', 'Қараша', 'Желтоқсан'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

export function monthName(month, locale = 'kz') {
  const list = MONTH_NAMES[locale] || MONTH_NAMES.kz;
  return list[Number(month) - 1] || '';
}

export function isKazakh(language) {
  return /^(kk|kz|қаз|каз|kazakh)/i.test(String(language || '').trim());
}

export function recordId(uid, bookId) {
  return `${uid}__${bookId}`;
}

// The id a program book is tracked under: the catalog book when it exists (so the
// library desk and the reservation system see the same book), then the 100 kitap
// entry, then an own id. Never a new copy of an existing book.
export function trackBookId(book) {
  return String(book?.catalogBookId || book?.hundredId || (book?.id ? `nbo_${book.id}` : ''));
}

/**
 * Can this person record books for the project?
 * Only students of grades 7–9 with a class for the current academic year.
 */
export function eligibility(role, profile, school) {
  if (role !== 'student') return { eligible: false, reason: 'not_student' };
  if (!profile) return { eligible: false, reason: 'no_profile' };
  if (!profile.className) return { eligible: false, reason: 'no_class' };
  if (school?.currentAcademicYear && profile.academicYear !== school.currentAcademicYear) return { eligible: false, reason: 'class_outdated' };
  const grade = Number(profile.grade) || Number(/^(\d{1,2})/.exec(String(profile.className))?.[1]) || 0;
  if (!ELIGIBLE_GRADES.includes(grade)) return { eligible: false, reason: 'grade', grade };
  return { eligible: true, reason: '', grade };
}

function historyItem(type, actor, at, note = '') {
  return { type, at, by: actor?.uid || 'system', role: actor?.role || 'system', note: String(note || '').slice(0, 200) };
}

function withHistory(record, item) {
  return [...(record.history || []).slice(-(MAX_HISTORY - 1)), item];
}

/**
 * Student changes their reading mark. Returns the next record, or null when
 * nothing changes (a repeated click), so no duplicate history or stats appear.
 */
export function applyReading(record, status, { actor, at }) {
  if (!READING_STATUSES.includes(status)) {
    const err = new Error('bad_status');
    err.code = 'bad_status';
    throw err;
  }
  const cur = record || {};
  if (cur.readingStatus === status) return null;
  const next = { ...cur, readingStatus: status, updatedAt: at };
  if (status === 'planned') {
    next.plannedAt = cur.plannedAt || at;
  }
  if (status === 'reading') {
    next.startedAt = cur.startedAt || at;
    next.finishedAt = null; // back from «finished» by mistake
  }
  if (status === 'finished') {
    next.startedAt = cur.startedAt || at;
    next.finishedAt = cur.finishedAt && cur.readingStatus === 'finished' ? cur.finishedAt : at;
  }
  next.history = withHistory(cur, historyItem(`reading_${status}`, actor, at));
  return next;
}

/**
 * Librarian hands a book over or takes it back. Repeated actions are refused,
 * a new hand-over after a return opens a new loan (counted as a new issue).
 */
export function applyLoan(record, action, { actor, at, reservationId = '', note = '' }) {
  const cur = record || {};
  const loans = [...(cur.loans || [])];
  const open = loans.length ? loans[loans.length - 1] : null;
  const isOpen = Boolean(open && !open.returnedAt);
  if (action === 'issue') {
    if (isOpen) {
      if (reservationId && open.reservationId === reservationId) return null;
      const err = new Error('already_issued');
      err.code = 'already_issued';
      throw err;
    }
    loans.push({ issuedAt: at, returnedAt: null, reservationId: String(reservationId || ''), issuedBy: actor?.uid || 'system' });
  } else if (action === 'return') {
    if (!isOpen) {
      if (reservationId && open?.reservationId === reservationId) return null;
      const err = new Error('not_issued');
      err.code = 'not_issued';
      throw err;
    }
    loans[loans.length - 1] = { ...open, returnedAt: at, returnedBy: actor?.uid || 'system' };
  } else {
    const err = new Error('bad_action');
    err.code = 'bad_action';
    throw err;
  }
  const last = loans[loans.length - 1];
  const next = {
    ...cur,
    loans: loans.slice(-MAX_LOANS),
    loanStatus: last.returnedAt ? 'returned' : 'issued',
    receivedAt: last.issuedAt,
    returnedAt: last.returnedAt || null,
    updatedAt: at,
  };
  // Getting the book starts the project for the student, nothing more: the reading
  // mark stays the student's own.
  if (!next.readingStatus) next.readingStatus = 'planned';
  next.history = withHistory(cur, historyItem(`loan_${action}`, actor, at, note));
  return next;
}

// ---------- personal summary (cabinet) ----------
export function personalSummary(records, books) {
  const list = (records || []).filter((r) => r && r.readingStatus);
  const programIds = new Set((books || []).map((b) => trackBookId(b)));
  const inProgram = list.filter((r) => programIds.has(r.bookId));
  const finished = inProgram.filter((r) => r.readingStatus === 'finished');
  const total = programIds.size;
  const byMonth = new Map();
  for (const r of finished) {
    const key = String(r.finishedAt || '').slice(0, 7);
    if (key) byMonth.set(key, (byMonth.get(key) || 0) + 1);
  }
  return {
    received: inProgram.filter((r) => (r.loans || []).length > 0).length,
    finished: finished.length,
    reading: inProgram.filter((r) => r.readingStatus === 'reading').length,
    planned: inProgram.filter((r) => r.readingStatus === 'planned').length,
    toReturn: inProgram.filter((r) => r.loanStatus === 'issued').length,
    remaining: Math.max(0, total - finished.length),
    total,
    percent: total ? Math.round((finished.length / total) * 100) : 0,
    byMonth: [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, value })),
  };
}

// ---------- staff statistics ----------
const inRange = (iso, from, to) => {
  if (!iso) return false;
  const t = String(iso);
  if (from && t < from) return false;
  if (to && t > to) return false;
  return true;
};

// `to` is a date (YYYY-MM-DD): include the whole day.
export function normalizeRange(from, to) {
  return {
    from: from ? `${String(from).slice(0, 10)}T00:00:00.000Z` : '',
    to: to ? `${String(to).slice(0, 10)}T23:59:59.999Z` : '',
  };
}

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Every number of the staff dashboard, from the raw data and the filters.
 *  data.students  [{ uid, name, className, grade, shanyrakId, shanyrakName, current }]
 *  data.records   birge_records documents
 *  data.books     program books (with bookId = trackBookId)
 *  filters        { year, month, from, to, grade, className, shanyrakId, uid, bookId, status }
 * Period filters (from/to) apply to the date of each event (issue, return, finish),
 * never to the date the record was created.
 */
export function computeStats(data, filters = {}) {
  const f = filters || {};
  const { from, to } = normalizeRange(f.from, f.to);
  const hasPeriod = Boolean(from || to);

  const books = (data.books || []).filter((b) => (!f.year || Number(b.year) === Number(f.year))
    && (!f.month || Number(b.month) === Number(f.month))
    && (!f.bookId || b.bookId === f.bookId));
  const bookIds = new Set(books.map((b) => b.bookId));

  const students = (data.students || []).filter((s) => (!f.grade || Number(s.grade) === Number(f.grade))
    && (!f.className || s.className === f.className)
    && (!f.shanyrakId || s.shanyrakId === f.shanyrakId)
    && (!f.uid || s.uid === f.uid));
  const studentById = new Map(students.map((s) => [s.uid, s]));
  const pool = students.filter((s) => s.current !== false);

  const matchesStatus = (r) => {
    if (!f.status) return true;
    if (READING_STATUSES.includes(f.status)) return r.readingStatus === f.status;
    if (f.status === 'issued') return r.loanStatus === 'issued';
    if (f.status === 'returned') return r.loanStatus === 'returned';
    return true;
  };
  const records = (data.records || []).filter((r) => studentById.has(r.uid) && bookIds.has(r.bookId) && r.readingStatus && matchesStatus(r));

  // Per-record facts inside the period.
  const facts = records.map((r) => {
    const loans = r.loans || [];
    const issues = loans.filter((l) => (hasPeriod ? inRange(l.issuedAt, from, to) : Boolean(l.issuedAt))).length;
    const returns = loans.filter((l) => l.returnedAt && (hasPeriod ? inRange(l.returnedAt, from, to) : true)).length;
    const outstanding = loans.filter((l) => l.issuedAt && (!to || l.issuedAt <= to) && (!l.returnedAt || (to && l.returnedAt > to))).length;
    const finished = r.readingStatus === 'finished' && (hasPeriod ? inRange(r.finishedAt, from, to) : true);
    const reading = r.readingStatus === 'reading' && (!to || !r.startedAt || r.startedAt <= to);
    const touched = !hasPeriod || issues > 0 || returns > 0 || finished
      || inRange(r.startedAt, from, to) || inRange(r.plannedAt, from, to) || inRange(r.updatedAt, from, to);
    return { r, issues, returns, outstanding, finished, reading, touched };
  });
  const active = facts.filter((x) => x.touched);

  const sum = (list, key) => list.reduce((s, x) => s + (typeof key === 'function' ? key(x) : x[key] ? (x[key] === true ? 1 : x[key]) : 0), 0);
  const participantsOf = (list) => new Set(list.map((x) => x.r.uid));

  const participants = participantsOf(active);
  const activeReaders = participantsOf(active.filter((x) => x.reading || x.finished || x.issues > 0));
  const finishedTotal = sum(active, 'finished');
  const programSize = bookIds.size;
  const kpi = {
    students: pool.length,
    participants: participants.size,
    activeReaders: activeReaders.size,
    issued: sum(active, 'issues'),
    finished: finishedTotal,
    uniqueTitlesRead: new Set(active.filter((x) => x.finished).map((x) => x.r.bookId)).size,
    reading: sum(active, 'reading'),
    returned: sum(active, 'returns'),
    notReturned: sum(facts, 'outstanding'),
    avgPerParticipant: participants.size ? round1(finishedTotal / participants.size) : 0,
    completion: pct(finishedTotal, pool.length * programSize),
    participation: pct(participants.size, pool.length),
    programSize,
  };

  const statusSplit = READING_STATUSES.map((key) => ({ key, value: active.filter((x) => x.r.readingStatus === key).length }));
  const participationSplit = [
    { key: 'participants', value: participants.size },
    { key: 'others', value: Math.max(0, pool.length - [...participants].filter((uid) => pool.some((s) => s.uid === uid)).length) },
  ];

  // ---------- classes ----------
  const classMap = new Map();
  const classOf = (uid) => studentById.get(uid);
  for (const s of students) {
    if (!s.className) continue;
    if (!classMap.has(s.className)) {
      classMap.set(s.className, { className: s.className, grade: Number(s.grade) || 0, students: 0, participants: new Set(), issued: 0, finished: 0, reading: 0, notReturned: 0 });
    }
    if (s.current !== false) classMap.get(s.className).students += 1;
  }
  for (const x of facts) {
    const s = classOf(x.r.uid);
    const row = s && classMap.get(s.className);
    if (!row) continue;
    row.notReturned += x.outstanding;
    if (!x.touched) continue;
    row.participants.add(x.r.uid);
    row.issued += x.issues;
    row.finished += x.finished ? 1 : 0;
    row.reading += x.reading ? 1 : 0;
  }
  const classRows = [...classMap.values()]
    .map((c) => ({
      className: c.className,
      grade: c.grade,
      students: c.students,
      participants: c.participants.size,
      issued: c.issued,
      finished: c.finished,
      reading: c.reading,
      notReturned: c.notReturned,
      avgPerStudent: c.students ? round1(c.finished / c.students) : 0,
      participation: pct(c.participants.size, c.students),
      completion: pct(c.finished, c.students * programSize),
    }))
    .sort((a, b) => a.grade - b.grade || a.className.localeCompare(b.className));

  const gradeRows = ELIGIBLE_GRADES.map((g) => {
    const rows = classRows.filter((c) => c.grade === g);
    return {
      grade: g,
      students: rows.reduce((s, c) => s + c.students, 0),
      participants: rows.reduce((s, c) => s + c.participants, 0),
      issued: rows.reduce((s, c) => s + c.issued, 0),
      finished: rows.reduce((s, c) => s + c.finished, 0),
    };
  });

  // ---------- students ----------
  const studentRows = students
    .map((s) => {
      const mine = facts.filter((x) => x.r.uid === s.uid);
      const touched = mine.filter((x) => x.touched);
      const last = mine.map((x) => x.r.updatedAt || '').sort().pop() || '';
      return {
        uid: s.uid,
        name: s.name,
        className: s.className,
        shanyrakName: s.shanyrakName || '',
        current: s.current !== false,
        received: sum(touched, 'issues'),
        finished: sum(touched, 'finished'),
        reading: sum(touched, 'reading'),
        returned: sum(touched, 'returns'),
        notReturned: sum(mine, 'outstanding'),
        completion: pct(sum(touched, 'finished'), programSize),
        lastActivity: last,
        participant: touched.length > 0,
      };
    })
    .sort((a, b) => String(a.className).localeCompare(String(b.className)) || String(a.name).localeCompare(String(b.name)));

  // ---------- books ----------
  const bookRows = books
    .map((b) => {
      const mine = active.filter((x) => x.r.bookId === b.bookId);
      const issued = sum(mine, 'issues');
      const finished = sum(mine, 'finished');
      const receivers = new Set(mine.filter((x) => (x.r.loans || []).length > 0).map((x) => x.r.uid));
      const finishedReceivers = mine.filter((x) => x.finished && receivers.has(x.r.uid)).length;
      return {
        bookId: b.bookId,
        title: b.title,
        author: b.author,
        year: b.year,
        month: b.month,
        issued,
        finished,
        reading: sum(mine, 'reading'),
        returned: sum(mine, 'returns'),
        completionOfReceivers: pct(finishedReceivers, receivers.size),
      };
    })
    .sort((a, b) => b.finished - a.finished || b.issued - a.issued || a.title.localeCompare(b.title));

  // ---------- months ----------
  const monthKeys = new Set();
  const year = Number(f.year) || Number(String(from || to).slice(0, 4)) || 0;
  const monthly = new Map();
  const bump = (key, field, uid) => {
    if (!key || (year && !key.startsWith(String(year)))) return;
    if (!monthly.has(key)) monthly.set(key, { month: key, finished: 0, issued: 0, returned: 0, active: new Set() });
    const m = monthly.get(key);
    if (field) m[field] += 1;
    if (uid) m.active.add(uid);
    monthKeys.add(key);
  };
  for (const x of facts) {
    const r = x.r;
    if (r.readingStatus === 'finished' && r.finishedAt && (!hasPeriod || inRange(r.finishedAt, from, to))) bump(r.finishedAt.slice(0, 7), 'finished', r.uid);
    for (const l of r.loans || []) {
      if (l.issuedAt && (!hasPeriod || inRange(l.issuedAt, from, to))) bump(l.issuedAt.slice(0, 7), 'issued', r.uid);
      if (l.returnedAt && (!hasPeriod || inRange(l.returnedAt, from, to))) bump(l.returnedAt.slice(0, 7), 'returned', r.uid);
    }
    if (r.startedAt && (!hasPeriod || inRange(r.startedAt, from, to))) bump(r.startedAt.slice(0, 7), '', r.uid);
  }
  if (year) for (let m = 1; m <= 12; m += 1) bump(`${year}-${String(m).padStart(2, '0')}`, '', '');
  const months = [...monthly.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ month: m.month, finished: m.finished, issued: m.issued, returned: m.returned, active: m.active.size }));

  return { kpi, statusSplit, participationSplit, gradeRows, classRows, studentRows, bookRows, months };
}

/** Records of one student, newest first, with the book title for the history view. */
export function studentHistory(records, books, uid) {
  const byId = new Map((books || []).map((b) => [b.bookId, b]));
  return (records || [])
    .filter((r) => r.uid === uid)
    .map((r) => ({ ...r, book: byId.get(r.bookId) || { title: r.bookTitle || r.bookId, author: r.bookAuthor || '' } }))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}
