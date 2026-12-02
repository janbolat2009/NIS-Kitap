import { schoolDay, shiftDay } from './schoolCalendar.js';

export function reportWeek(day) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}

// Each stage has its own denominator. A zero duration really is zero;
// a missing pair of timestamps returns null.
function delay(rows, first, second) {
  const values = rows.map((row) => {
    const a = Date.parse(first(row)), b = Date.parse(second(row));
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 60_000 : null;
  }).filter((value) => value !== null).sort((a, b) => a - b);
  const n = values.length;
  const median = n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : null;
  return { samples: n, minutes: median === null ? null : Math.round(median) };
}

function countBy(rows, key) {
  const counts = new Map();
  for (const row of rows) {
    const value = key(row);
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return counts;
}

const dated = (rows, date, offset) => countBy(rows, (row) => schoolDay(date(row), offset));
const initial = (row) => row.createdAt || row.reservedAt;

export function aggregateLibraryReport({ reservations, issues, returns, cancellations, expirations, marks, pending, confirmed,
  upcoming, overdue, demand, offset, from, to, bookInfo }) {
  const closedIssued = issues.filter((row) => !row.walkIn);
  const closedCancelled = cancellations.filter((row) => !row.walkIn);
  const closedExpired = expirations.filter((row) => !row.walkIn);
  const closed = closedIssued.length + closedCancelled.length + closedExpired.length;
  const preparedExpired = closedExpired.filter((row) => row.preparedAt || row.pickup?.start).length;
  const acceptedPickup = (row) => row.notification?.sentAt;
  const delayStages = {
    prepare: delay(reservations, initial, (row) => row.preparedAt),
    notify: delay(reservations, (row) => row.preparedAt, acceptedPickup),
    collect: delay(reservations, (row) => {
      const sent = acceptedPickup(row);
      return row.preparedAt && Date.parse(sent) >= Date.parse(row.preparedAt) ? sent : '';
    }, (row) => row.issuedAt),
  };
  const topBy = (rows) => [...countBy(rows, (row) => row.bookId)]
    .sort(([a, an], [b, bn]) => bn - an || a.localeCompare(b)).slice(0, 10)
    .map(([bookId, count]) => ({ bookId, title: bookInfo(bookId).title, count }));
  const marksByReaderBook = new Map();
  for (const mark of marks) {
    const day = schoolDay(mark.occurredAt, offset);
    if (!day || !mark.uid || !(mark.hundredId || mark.bookId)) continue;
    const key = `${day}__${mark.uid}__${mark.hundredId || mark.bookId}`;
    if (!marksByReaderBook.has(key)) marksByReaderBook.set(key, mark);
  }
  const checkedMarks = [...marksByReaderBook.values()];
  const days = {
    booked: dated(reservations, initial, offset), issued: dated(issues, (row) => row.issuedAt, offset),
    returned: dated(returns, (row) => row.returnedAt, offset), expired: dated(closedExpired, (row) => row.expiredAt, offset),
    marked: dated(checkedMarks, (row) => row.occurredAt, offset), confirmed: dated(confirmed, (row) => row.verifiedAt, offset),
  };
  const weekNames = new Map();
  for (let day = from; day && day <= to; day = shiftDay(day, 1)) {
    const week = reportWeek(day);
    const row = weekNames.get(week) || { week };
    for (const [key, counts] of Object.entries(days)) row[key] = (row[key] || 0) + (counts.get(day) || 0);
    weekNames.set(week, row);
  }
  const schedule = [...dated(upcoming, (row) => row.dueDate, offset)]
    .sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count }));
  return {
    totals: {
      booked: reservations.length, issued: issues.length, returned: returns.length, closed, cancelled: closedCancelled.length,
      expired: closedExpired.length, preparedExpired, expiredShare: closed ? closedExpired.length / closed : null,
      marked: checkedMarks.length, pending: pending.length, confirmed: confirmed.length, upcoming: upcoming.length, overdue: overdue.length,
    },
    delays: delayStages, topBookings: topBy(reservations), topIssues: topBy(issues),
    weeks: [...weekNames.values()], schedule, overdueBooks: topBy(overdue), demand,
  };
}
