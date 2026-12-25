import { matchGenre } from '@/config/genres';
import { getBookId } from '@/lib/bookId';
import { FLAG_DESCRIBED, FLAG_DUPLICATE, detailShard, isDescribed, titleKey } from '@/lib/catalogFormat';
import { fetchJson, loadCatalogData } from './catalogData';

export { matchGenre };

let cachedBooks = null;
let loadPromise = null;
// Filtered lists per genre / language.
const listCache = new Map();

const languageCache = new Map();

/**
 * Нормализация языка к каноническому виду в базе данных: 'Қазақ', 'Русский', 'English'
 */
export function normalizeLanguage(lang) {
  if (!lang) return '';
  const key = String(lang);
  let value = languageCache.get(key);
  if (value === undefined) {
    value = resolveLanguage(key);
    languageCache.set(key, value);
  }
  return value;
}

function resolveLanguage(lang) {
  const clean = String(lang).toLowerCase().trim();

  // Kazakh
  if (
    clean === 'kz' ||
    clean === 'kazakh' ||
    clean === 'казахский' ||
    clean === 'казах' ||
    clean === 'қазақ' ||
    clean === 'қазақша' ||
    clean.includes('қазақ') ||
    clean.includes('казах')
  ) {
    return 'Қазақ';
  }

  // English
  if (
    clean === 'en' ||
    clean === 'english' ||
    clean === 'английский' ||
    clean === 'англ' ||
    clean === 'ағылшын' ||
    clean.includes('english') ||
    clean.includes('англ') ||
    clean.includes('ағылшын')
  ) {
    return 'English';
  }

  // Russian
  if (
    clean === 'ru' ||
    clean === 'russian' ||
    clean === 'русский' ||
    clean === 'рус' ||
    clean === 'орыс' ||
    clean.includes('рус') ||
    clean.includes('орыс')
  ) {
    return 'Русский';
  }

  return lang;
}

/**
 * Проверка соответствия языка книги и выбранного фильтра
 */
export function matchLanguage(bookLang, targetLang) {
  if (!targetLang) return true;
  const normBook = normalizeLanguage(bookLang);
  const normTarget = normalizeLanguage(targetLang);

  if (normBook && normTarget) {
    return normBook === normTarget;
  }
  return String(bookLang || '').toLowerCase().includes(String(targetLang).toLowerCase());
}

const NO_GENRE = Object.freeze(['Другое']);

// Records are frozen, so Vue does not wrap thousands of them in reactive proxies.
function makeBook({ title, author, genre, year, copies, language, flags }, idx) {
  return Object.freeze({
    _id: `local-${idx}`,
    // The server derives the id from the catalog record, where an unknown author is
    // empty; the placeholder shown to readers must not become part of the id.
    ...(author ? {} : { id: getBookId({ title, author: '', language }) }),
    title: title || 'Без названия',
    author: author || 'Не указан',
    genre: genre.length ? genre : NO_GENRE,
    year,
    copies,
    language: language || 'Русский',
    described: Boolean(flags & FLAG_DESCRIBED),
    duplicateTitle: Boolean(flags & FLAG_DUPLICATE),
  });
}

function unpack({ genres, languages, books }) {
  const single = genres.map((g) => Object.freeze([g]));
  return books.map(([title, author, genre, year, copies, language, flags], idx) => makeBook({
    title, author, year, copies, flags,
    genre: Array.isArray(genre) ? Object.freeze(genre.map((g) => genres[g])) : single[genre],
    language: languages[language],
  }, idx));
}

let rawRequest = null;
/** The complete source file (3.6 MB): only for a tab left open across a deploy and the offline AI search. */
export function loadFullBooks() {
  rawRequest ||= fetchJson(`${import.meta.env.BASE_URL}data/books.json`)
    .then((list) => list.filter((b) => b.visible !== false))
    .catch((err) => { rawRequest = null; throw err; });
  return rawRequest;
}

async function loadBooks() {
  try {
    return unpack(await loadCatalogData());
  } catch {
    // This build's hashed file is gone after a newer deploy.
    const list = await loadFullBooks();
    return list.map((b, idx) => makeBook({
      title: b.title, author: b.author, genre: [].concat(b.genre || []), year: String(b.year || ''),
      copies: Number(b.copies ?? 1), language: b.language, flags: isDescribed(b.description) ? FLAG_DESCRIBED : 0,
    }, idx));
  }
}

/** Books that are already in memory, or an empty list. */
export const loadedBooks = () => cachedBooks || [];

/**
 * Загрузка каталога (один запрос на сессию, параллельные вызовы делят один promise).
 * Возвращаемый массив и книги неизменяемы (frozen); описание — в getBookDetails().
 */
export function getBooks() {
  loadPromise ||= loadBooks().then((books) => {
    cachedBooks = Object.freeze(books);
    return cachedBooks;
  }).catch(() => {
    loadPromise = null; // the next call tries again
    return [];
  });
  return loadPromise;
}

const shardUrls = import.meta.glob('../generated/details/*.json', { query: '?url', import: 'default', eager: true });
const shards = new Map();

/** Описание и ISBN одной книги. */
export async function getBookDetails(bookId) {
  const n = detailShard(bookId);
  if (!shards.has(n)) shards.set(n, fetchJson(shardUrls[`../generated/details/${String(n).padStart(2, '0')}.json`]));
  try {
    const [description = '', isbn = ''] = (await shards.get(n))[bookId] || [];
    return { description, isbn };
  } catch {
    shards.delete(n);
    const full = await loadFullBooks().then((list) => list.find((b) => getBookId(b) === bookId)).catch(() => null);
    return { description: full?.description || '', isbn: full?.isbn || '' };
  }
}

/**
 * Фильтрация книг по жанру
 */
export async function getBooksByGenre(genreName) {
  const books = await getBooks();
  if (!genreName) return books;

  const key = `g:${genreName}`;
  if (!listCache.has(key)) listCache.set(key, books.filter((b) => matchGenre(b.genre, genreName)));
  return listCache.get(key);
}

/**
 * Фильтрация книг по языку (с нормализацией KZ / RU / EN)
 */
export async function getBooksByLanguage(lang) {
  const books = await getBooks();
  if (!lang) return books;

  const key = `l:${lang}`;
  if (!listCache.has(key)) listCache.set(key, books.filter((b) => matchLanguage(b.language, lang)));
  return listCache.get(key);
}

/**
 * Получение книги по названию из адреса страницы (vue-router уже раскодировал его).
 * bookId различает книги с одинаковым названием.
 */
export function findBook(books, title, bookId = '') {
  const key = titleKey(title);
  if (!key) return null;
  const same = books.filter((b) => titleKey(b.title) === key);
  return (bookId && same.find((b) => getBookId(b) === bookId))
    || same[0]
    || books.find((b) => titleKey(b.title).includes(key))
    || null;
}

export async function getBookByTitle(title, bookId = '') {
  return findBook(await getBooks(), title, bookId);
}

/** Адрес страницы книги; id добавляется, только если название не уникально. */
export function bookRoute(book) {
  return {
    name: 'BookDetail',
    params: { title: book.title },
    ...(book.duplicateTitle ? { query: { id: getBookId(book) } } : {}),
  };
}

// Reservations, availability and reading marks moved to src/services/library.js
// (server API /api/v2 with Firestore reads).
