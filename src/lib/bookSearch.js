export function normalizeBookSearch(text) {
  return String(text ?? '').normalize('NFC').toLowerCase().replaceAll('ё', 'е');
}

const texts = new WeakMap();
/** Normalized title, author and genres of a catalog book, prepared on the first search. */
export function bookSearchText(book) {
  let text = texts.get(book);
  if (text === undefined) {
    text = normalizeBookSearch([book.title, book.author, ...book.genre].join(' '));
    texts.set(book, text);
  }
  return text;
}

export function searchBooks(books, query) {
  const words = normalizeBookSearch(query).trim().split(/\s+/).filter(Boolean);
  return words.length ? books.filter((b) => words.every((word) => bookSearchText(b).includes(word))) : books;
}

// One shared collator, made on the first sort: localeCompare(…, 'ru') sets one up again
// on every comparison.
let collator = null;
export const compareTitles = (a, b) => {
  collator ??= new Intl.Collator('ru');
  return collator.compare(a.title || '', b.title || '');
};

const SORTERS = {
  title: compareTitles,
  'year-desc': (a, b) => Number(b.year || 0) - Number(a.year || 0),
  'copies-desc': (a, b) => Number(b.copies || 0) - Number(a.copies || 0),
};
export function sortBooks(books, sortBy) {
  return SORTERS[sortBy] ? [...books].sort(SORTERS[sortBy]) : books;
}
