import { schoolDay } from './schoolCalendar.js';

export function trackId(entry) {
  return entry.readingBookId || entry.catalogBookId || entry.id;
}

export function hundredProgress(map, entry) {
  const own = map.get(entry.id) || map.get(trackId(entry));
  const legacy = entry.catalogBookId && map.get(entry.catalogBookId);
  if (own && (!own.hundredId || own.hundredId === entry.id)) return own;
  return legacy?.hundredId === entry.id ? legacy : null;
}

export function readingCalendar(entries, progress, goals, offset, now = Date.now()) {
  const current = schoolDay(now, offset).slice(0, 7);
  const byMonth = new Map([[current, []]]);
  const live = { reading: 0, pending: 0, marked: 0 };
  for (const entry of entries) {
    const record = hundredProgress(progress, entry);
    if (!record || (!record.isHundred && record.hundredId !== entry.id)) continue;
    if (record.verificationStatus === 'confirmed') {
      const month = schoolDay(record.verifiedAt, offset).slice(0, 7);
      if (!month) continue;
      if (!byMonth.has(month)) byMonth.set(month, []);
      byMonth.get(month).push({ id: entry.id, title: entry.title, verifiedAt: record.verifiedAt });
    } else if (record.verificationStatus === 'pending') live.pending++;
    else if (record.status === 'finished') live.marked++;
    else if (record.status === 'reading') live.reading++;
  }
  for (const month of Object.keys(goals)) if (!byMonth.has(month)) byMonth.set(month, []);
  const months = [...byMonth].sort(([a], [b]) => b.localeCompare(a)).map(([month, books]) => {
    const goal = goals[month] || 0;
    return { month, goal, confirmed: books.length, remaining: Math.max(0, goal - books.length),
      books: books.sort((a, b) => String(b.verifiedAt).localeCompare(String(a.verifiedAt))) };
  });
  return { current, months, live };
}

export function bookLanguage(value) {
  const language = String(value || '').trim().toLowerCase();
  if (/^(kk|kz)$|қазақ|казах|kazakh/u.test(language)) return 'kz';
  if (/^ru$|русск|орыс|russian/u.test(language)) return 'ru';
  if (/^en$|англий|ағылш|english/u.test(language)) return 'en';
  return '';
}

export function hundredLanguage(entry) {
  return bookLanguage(entry.catalogLanguage) || ({ kazakh: 'kz', russian: 'ru' })[entry.section] || '';
}
