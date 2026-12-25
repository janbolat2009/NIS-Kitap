import fs from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { packCatalog } from '../scripts/build-catalog.mjs';
import { getBookId } from '../src/lib/bookId.js';
import { detailShard } from '../src/lib/catalogFormat.js';
import { genreGroup, getUniqueGenres, matchGenre } from '../src/config/genres.js';
import { searchBooks, sortBooks } from '../src/lib/bookSearch.js';

const source = JSON.parse(fs.readFileSync('public/data/books.json', 'utf8'));
const visible = source.filter((b) => b.visible !== false);
const packed = packCatalog(source);

describe('compact catalog', () => {
  let service;
  let books;
  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => packed.catalog })));
    service = await import('../src/services/bookService.js');
    books = await service.getBooks();
    vi.unstubAllGlobals();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('holds every visible book and nothing hidden', () => {
    expect(books).toHaveLength(visible.length);
    books.forEach((b, i) => {
      expect(b.title).toBe(visible[i].title);
      expect(b.copies).toBe(Number(visible[i].copies ?? 1));
      expect(b.genre).toEqual([].concat(visible[i].genre));
      expect(b.language).toBe(visible[i].language);
    });
  });

  it('gives a book the id the server knows it by, also without an author', () => {
    expect(visible.some((b) => !b.author)).toBe(true);
    books.forEach((b, i) => expect(getBookId(b)).toBe(getBookId(visible[i])));
  });

  it('keeps the description of every book', () => {
    for (const b of visible) {
      const id = getBookId(b);
      const [description] = packed.details[detailShard(id)][id];
      if (b.description) expect(description).not.toBe('');
    }
  });

  it('finds titles with a percent sign: the router has decoded the address already', () => {
    const withPercent = visible.filter((b) => b.title.includes('%'));
    expect(withPercent.length).toBeGreaterThan(0);
    for (const b of withPercent) expect(service.findBook(books, b.title)?.title).toBe(b.title);
  });

  it('opens exactly the chosen book when several share a title', () => {
    expect(books.some((b) => b.duplicateTitle)).toBe(true);
    for (const b of books) {
      const { params, query } = service.bookRoute(b);
      if (!query && !b.duplicateTitle) continue;
      expect(getBookId(service.findBook(books, params.title, query.id))).toBe(getBookId(b));
    }
    expect(service.findBook(books, books[0].title, 'bk_00000000')).toBe(books[0]);
    expect(service.findBook(books, '')).toBeNull();
  });

  it('falls back to the full file when the hashed one is gone', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).endsWith('data/books.json')
      ? { ok: true, json: async () => source } : { ok: false, status: 404 })));
    const fresh = await import('../src/services/bookService.js');
    const list = await fresh.getBooks();
    expect(list).toHaveLength(visible.length);
    const at = visible.findIndex((b) => b.description);
    expect((await fresh.getBookDetails(getBookId(list[at]))).description).not.toBe('');
  });
});

describe('genres', () => {
  it('prefers an exact name over a partial match', () => {
    expect(genreGroup('Балалар әдебиеті').key).toBe('childrenLiterature');
    expect(genreGroup('Ғылым').key).toBe('science');
    expect(genreGroup('Тарихи роман').key).toBe('history');
    expect(genreGroup('Приключение').key).toBe('adventure');
    expect(genreGroup('')).toBeNull();
  });

  it('shows as many books as the counter of the genre promises', () => {
    for (const g of getUniqueGenres(visible)) {
      expect([g.value, visible.filter((b) => matchGenre(b.genre, g.value)).length]).toEqual([g.value, g.count]);
    }
  });
});

describe('search and sorting', () => {
  const list = [
    { title: 'Ёлка', author: 'А', genre: ['Сказки'], year: '1999', copies: 1 },
    { title: 'Абай жолы', author: 'М. Әуезов', genre: ['Классика'], year: '2010', copies: 5 },
  ];
  it('matches every word in title, author or genre', () => {
    expect(searchBooks(list, ' елка ')).toEqual([list[0]]);
    expect(searchBooks(list, 'абай классика')).toEqual([list[1]]);
    expect(searchBooks(list, '  ')).toBe(list);
  });
  it('sorts a copy', () => {
    expect(sortBooks(list, 'title')[0]).toBe(list[1]);
    expect(sortBooks(list, 'year-desc')[0]).toBe(list[1]);
    expect(sortBooks(list, 'default')).toBe(list);
  });
});
