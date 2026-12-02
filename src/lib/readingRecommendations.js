import { hundredLanguage, hundredProgress } from './hundredReading.js';

const normalize = (value) => String(value || '').toLowerCase().trim().replace(/\s+/g, ' ');
const genreOf = (entry) => normalize(entry.genre).split(',')[0];

export function shortlistReading(books, progress, grade, availabilityLimit = 14) {
  const languages = new Map();
  const genres = new Set();
  const known = books.map((book) => ({ book, record: hundredProgress(progress, book) }));
  let history = false;
  for (const { book, record } of known) {
    if (record?.status === 'want') history = true;
    if (record?.status !== 'reading' && record?.verificationStatus !== 'confirmed') continue;
    history = true;
    const language = hundredLanguage(book);
    if (language) languages.set(language, (languages.get(language) || 0) + 1);
    const genre = genreOf(book);
    if (genre) genres.add(genre);
  }
  const preferred = [...languages].sort((a, b) => b[1] - a[1]);
  const preferredLanguage = preferred[0]?.[1] >= 2 && preferred[0][1] > (preferred[1]?.[1] || 0) ? preferred[0][0] : '';
  const candidates = known.filter(({ book, record }) => book.isActive !== false && (!grade || !book.grade || book.grade <= grade)
    && !['reading', 'finished'].includes(record?.status) && !['confirmed', 'pending'].includes(record?.verificationStatus));
  const scored = candidates.map(({ book, record }) => {
    const language = hundredLanguage(book);
    const genre = genreOf(book);
    const reasons = [];
    let score = book.catalogBookId ? 2 : 0;
    if (record?.status === 'want') { score += 10; reasons.push('wish'); }
    if (grade && book.grade === grade) { score += 5; reasons.push('grade'); }
    if (preferredLanguage && language === preferredLanguage) { score += 4; reasons.push('language'); }
    if (genres.has(genre)) { score += 3; reasons.push('genre'); }
    if (!reasons.length) reasons.push(history ? 'program' : 'starter');
    return { book, score, reasons, genre, language };
  });
  scored.sort((a, b) => b.score - a.score || a.book.order - b.book.order);
  return { history, candidates: diverse(scored, availabilityLimit) };
}

function diverse(candidates, limit) {
  const remaining = [...candidates];
  const picked = [];
  const authors = new Map(), genres = new Map(), languages = new Map();
  function pickScore(row) {
    return row.score - (authors.get(normalize(row.book.author)) || 0) * 7
      - (genres.get(row.genre) || 0) * 4 - (languages.get(row.language) || 0) * 2;
  }
  while (remaining.length && picked.length < limit) {
    const best = remaining.reduce((best, row, index) => pickScore(row) > pickScore(remaining[best]) ? index : best, 0);
    const [item] = remaining.splice(best, 1);
    picked.push(item);
    for (const [count, key] of [[authors, normalize(item.book.author)], [genres, item.genre], [languages, item.language]]) {
      if (key) count.set(key, (count.get(key) || 0) + 1);
    }
  }
  return picked;
}

export function finishRecommendations(candidates, stock, limit = 5) {
  return diverse(candidates.map((candidate) => {
    const id = candidate.book.catalogBookId;
    const counter = id && stock.get(id);
    const availability = !id ? 'unlinked' : !counter ? 'unknown' : counter.available > 0 ? 'free' : counter.total > 0 ? 'waitlist' : 'unknown';
    return { ...candidate, availability, score: candidate.score + (availability === 'free' ? 4 : availability === 'waitlist' ? 1 : 0) };
  }), limit);
}
