import { db } from '../admin.js';
import { catalogBook, hundredEntry } from '../catalog.js';
import { fail, str } from '../http.js';
import { getSchool } from '../settings.js';
import { bookLanguage, hundredLanguage } from '../../../src/lib/hundredReading.js';
import { aggregateLibraryReport } from '../../../src/lib/libraryStatistics.js';
import { parseSchoolDay, schoolDay, schoolDayStart, shiftDay } from '../../../src/lib/schoolCalendar.js';
import { availability } from '../../../src/lib/loans.js';

const RANGE_LIMIT = 300;
const DEMAND_LIMIT = 50;
const coll = (name) => db().collection(name);
const dates = ['createdAt', 'reservedAt', 'issuedAt', 'returnedAt', 'cancelledAt', 'expiredAt'];
const loanFields = ['bookId', 'bookTitle', 'status', 'walkIn', ...dates, 'preparedAt', 'pickup.start', 'notification.sentAt', 'dueDate'];
const readFields = ['bookId', 'hundredId', 'bookTitle', 'language', 'uid', 'occurredAt', 'requestedAt', 'verifiedAt'];

function bookInfo(bookId, row = {}) {
  const catalog = catalogBook(bookId);
  const entry = hundredEntry(row.hundredId || bookId);
  return {
    title: entry?.title || catalog?.title || row.bookTitle || bookId,
    author: entry?.author || catalog?.author || '',
    language: (entry && hundredLanguage(entry)) || bookLanguage(catalog?.language || row.language),
  };
}

function sliceResult(snapshot, limit) {
  return { rows: snapshot.docs.slice(0, limit).map((doc) => ({ id: doc.id, ...doc.data() })), size: snapshot.size, limited: snapshot.size > limit };
}

async function range(query, key, from, to, fields, limit = RANGE_LIMIT) {
  let bounded = query.where(key, '>=', from);
  if (to) bounded = bounded.where(key, '<', to);
  return sliceResult(await bounded.orderBy(key).select(...fields).limit(limit + 1).get(), limit);
}

export async function libraryReport(query = {}, now = Date.now()) {
  const started = Date.now();
  const { utcOffset: offset } = await getSchool();
  const today = schoolDay(now, offset);
  const from = parseSchoolDay(query.from || shiftDay(today, -27));
  const to = parseSchoolDay(query.to || today);
  if (!from || !to || to < from || to > shiftDay(from, 91)) fail(400, 'library_report_period');
  const term = str(query.book, { max: 120, field: 'book' }).toLocaleLowerCase();
  const language = str(query.language, { max: 2, field: 'language' });
  if (language && !['kz', 'ru', 'en'].includes(language)) fail(400, 'bad_value');
  const lower = new Date(schoolDayStart(from, offset)).toISOString();
  const upper = new Date(schoolDayStart(shiftDay(to, 1), offset)).toISOString();
  const loan = coll('reservations');
  const issued = loan.where('status', '==', 'issued');
  const reading = coll('reading_progress').where('isHundred', '==', true);
  const marks = coll('reading_events').where('isHundred', '==', true).where('type', '==', 'status_finished');
  const upcomingUntil = new Date(schoolDayStart(shiftDay(today, 7), offset)).toISOString();
  const nowIso = new Date(now).toISOString();
  const requests = [
    ...dates.map((field) => range(loan, field, lower, upper, loanFields)),
    range(marks, 'occurredAt', lower, upper, readFields),
    range(reading.where('verificationStatus', '==', 'pending'), 'requestedAt', lower, upper, readFields),
    range(reading.where('verificationStatus', '==', 'confirmed'), 'verifiedAt', lower, upper, readFields),
    range(issued, 'dueDate', nowIso, upcomingUntil, ['bookId', 'bookTitle', 'dueDate']),
    range(issued, 'dueDate', '1900-01-01', nowIso, ['bookId', 'bookTitle', 'dueDate']),
    coll('waitlist_books').where('active', '>', 0).orderBy('active', 'desc').limit(DEMAND_LIMIT + 1)
      .get().then((snapshot) => sliceResult(snapshot, DEMAND_LIMIT)),
  ];
  const results = await Promise.all(requests);
  const [created, legacy, checkedOut, returned, cancelled, expired, marked, pending, confirmed, upcoming, overdue, queue] = results;
  const matches = (row) => {
    if (!term && !language) return true;
    const info = bookInfo(row.bookId, row);
    return (!language || info.language === language)
      && (!term || `${info.title} ${info.author}`.toLocaleLowerCase().includes(term) || row.bookId === term);
  };
  const queues = queue.rows.filter(matches);
  const stocks = queues.length ? await db().getAll(...queues.map((row) => coll('inventory').doc(row.bookId)), { fieldMask: ['total', 'held', 'issued'] }) : [];
  const demand = queues.map((row, index) => {
    const stock = stocks[index].data();
    return { bookId: row.bookId, title: bookInfo(row.bookId).title,
      total: stock ? availability(stock).total : null, available: stock ? availability(stock).available : null,
      waiting: row.waiting || 0, offered: row.offered || 0 };
  });
  const reservations = [...new Map([...created.rows, ...legacy.rows.filter((row) => !row.createdAt)].map((row) => [row.id, row])).values()]
    .filter((row) => !row.walkIn && matches(row));
  const report = aggregateLibraryReport({
    reservations, issues: checkedOut.rows.filter(matches), returns: returned.rows.filter(matches),
    cancellations: cancelled.rows.filter(matches), expirations: expired.rows.filter(matches), marks: marked.rows.filter(matches),
    pending: pending.rows.filter(matches), confirmed: confirmed.rows.filter(matches),
    upcoming: upcoming.rows.filter(matches), overdue: overdue.rows.filter(matches), demand, offset, from, to, bookInfo,
  });
  return {
    ...report, from, to, utcOffset: offset, today, asOf: nowIso, limited: results.some((result) => result.limited),
    readDocuments: 1 + results.reduce((sum, item) => sum + item.size, 0) + stocks.length,
    elapsedMs: Date.now() - started,
  };
}
