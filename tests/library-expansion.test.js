import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readingCalendar } from '../src/lib/hundredReading.js';
import { shortlistReading, finishRecommendations } from '../src/lib/readingRecommendations.js';
import { aggregateLibraryReport } from '../src/lib/libraryStatistics.js';
import { parseSchoolDay, schoolDay } from '../src/lib/schoolCalendar.js';
import { reminderTime, renderLibraryNotice } from '../api/_lib/domain/libraryNotices.js';
import { normalizeDescription } from '../api/_lib/domain/hundredDescriptions.js';
import { publishedDescriptions, reviewNotes } from '../api/_lib/data/hundredDescriptions.js';

const sample = [
  { id: 'h1', catalogBookId: 'a', order: 1, title: 'One', author: 'One Author', genre: 'роман', section: 'kazakh', grade: 8 },
  { id: 'h2', catalogBookId: 'b', order: 2, title: 'Two', author: 'One Author', genre: 'роман', section: 'kazakh', grade: 8 },
  { id: 'h3', catalogBookId: 'c', order: 3, title: 'Three', author: 'One Author', genre: 'роман', section: 'kazakh', grade: 8 },
  { id: 'h4', catalogBookId: 'd', order: 4, title: 'Four', author: 'Other Author', genre: 'поэма', section: 'russian', grade: 8 },
  { id: 'h5', catalogBookId: 'e', order: 5, title: 'Five', author: 'Fifth Author', genre: 'поэма', section: 'foreign', grade: 9 },
  { id: 'h6', catalogBookId: 'a', readingBookId: 'h6', order: 6, title: 'Other work in one volume', author: 'Sixth Author', genre: 'әңгіме', section: 'kazakh', grade: 8 },
];

describe('school dates and reminders', () => {
  it('uses the preceding school calendar day even when midnight falls on a different UTC date', () => {
    const deadline = '2026-12-02T19:15:00.000Z';
    const time = reminderTime(deadline, '+05:00');
    expect(time.day).toBe('2026-12-02');
    expect(new Date(time.scheduledAt).toISOString()).toBe('2026-12-01T19:00:00.000Z');
    expect(schoolDay(time.deadlineAt, '+05:00')).toBe('2026-12-03');
    expect(reminderTime(null, '+05:00')).toBeNull();
    expect(parseSchoolDay('2026-02-31')).toBe('');
  });

  it('renders school time and pickup location in the reader language', () => {
    const job = { kind: 'pickup', deadlineAt: Date.parse('2026-12-02T19:15:00Z') };
    const book = { bookTitle: 'Қараш-Қараш оқиғасы', pickup: { date: '2026-12-02', from: '14:00', to: '16:00', place: 'Зал 2' } };
    for (const language of ['ru', 'kz']) {
      const letter = renderLibraryNotice(job, book, language, '+05:00');
      expect(letter.text).toContain('00:15');
      expect(letter.text).toContain('Зал 2');
      expect(letter.text).toContain('14:00–16:00');
      expect(letter.text).toContain('https://www.niskitap.site/profile?tab=loans');
    }
  });
});

describe('reading goals and next books', () => {
  it('uses only currently confirmed works and recalculates after revoking a confirmation', () => {
    const time = Date.parse('2026-12-04T12:00:00Z');
    const rows = new Map([
      ['a', { hundredId: 'h1', verificationStatus: 'confirmed', status: 'finished', verifiedAt: '2026-11-30T19:01:00Z' }],
      ['b', { hundredId: 'h2', verificationStatus: 'pending', status: 'finished' }],
      ['c', { hundredId: 'h3', verificationStatus: 'none', status: 'finished' }],
      ['d', { hundredId: 'h4', verificationStatus: 'none', status: 'reading' }],
      ['e', { hundredId: 'h5', verificationStatus: 'confirmed', status: 'finished', verifiedAt: '2026-11-30T18:59:00Z' }],
    ]);
    const goals = { '2026-12': 3, '2026-10': 2 };
    const before = readingCalendar(sample, rows, goals, '+05:00', time);
    expect(before.live).toEqual({ pending: 1, marked: 1, reading: 1 });
    expect(before.months.map(({ month, confirmed, remaining }) => ({ month, confirmed, remaining }))).toEqual([
      { month: '2026-12', confirmed: 1, remaining: 2 }, { month: '2026-11', confirmed: 1, remaining: 0 },
      { month: '2026-10', confirmed: 0, remaining: 2 },
    ]);
    rows.get('a').verificationStatus = 'revoked';
    const after = readingCalendar(sample, rows, goals, '+05:00', time);
    expect(after.months[0]).toMatchObject({ confirmed: 0, remaining: 3, books: [] });
  });

  it('does not count both titles for a legacy confirmation tied to a collected edition', () => {
    const map = new Map([['a', { hundredId: 'h6', status: 'finished', verificationStatus: 'confirmed', verifiedAt: '2026-12-01T08:00:00Z' }]]);
    const result = readingCalendar(sample, map, {}, '+05:00', Date.parse('2026-12-02'));
    expect(result.months[0].books.map((row) => row.id)).toEqual(['h6']);
  });

  it('excludes confirmed, pending and current reading, respects grade, and states known availability only', () => {
    const progress = new Map([
      ['a', { hundredId: 'h1', status: 'finished', verificationStatus: 'confirmed' }],
      ['b', { status: 'reading' }], ['c', { status: 'want' }],
    ]);
    const { history, candidates } = shortlistReading(sample, progress, 8);
    expect(history).toBe(true);
    expect(candidates.map(({ book }) => book.id)).not.toContain('h1');
    expect(candidates.map(({ book }) => book.id)).not.toContain('h2');
    expect(candidates.map(({ book }) => book.id)).not.toContain('h5');
    const picks = finishRecommendations(candidates, new Map([['c', { total: 1, available: 0 }], ['d', { total: 1, available: 1 }]]));
    expect(picks.find(({ book }) => book.id === 'h3')).toMatchObject({ reasons: expect.arrayContaining(['wish', 'grade', 'language']), availability: 'waitlist' });
    expect(picks.find(({ book }) => book.id === 'h4').availability).toBe('free');
    expect(picks.find(({ book }) => book.id === 'h6').availability).toBe('unknown');
    const starter = shortlistReading(sample, new Map(), 0);
    expect(starter.history).toBe(false);
    expect(new Set(finishRecommendations(starter.candidates, new Map(), 3).map((pick) => pick.book.author)).size).toBeGreaterThan(1);
  });
});

describe('editorial publication and aggregated statistics', () => {
  it('contains only checked, individually linked works and validates librarian input', () => {
    const { books } = JSON.parse(readFileSync('public/data/hundred-books.json', 'utf8'));
    const ids = new Set(books.map((book) => book.id));
    const keys = Object.keys(publishedDescriptions);
    expect(books).toHaveLength(100);
    expect(keys.length).toBeGreaterThan(15);
    for (const key of keys) {
      expect(ids.has(key)).toBe(true);
      expect(reviewNotes[key]).toBeUndefined();
      expect(publishedDescriptions[key]).toMatchObject({ status: 'published', reviewedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
      expect(Object.keys(normalizeDescription(publishedDescriptions[key]).text).sort()).toEqual(['en', 'kz', 'ru']);
    }
    for (const key of Object.keys(reviewNotes)) expect(ids.has(key)).toBe(true);
    expect(() => normalizeDescription({ language: 'en', text: { ru: 'Тестовое описание произведения из учебного списка.' }, source: 'Some book' })).toThrow('description_language_required');
    expect(() => normalizeDescription({ language: 'en', text: { en: 'A real text could be provided for the existing edition.' }, source: 'Some book', url: 'javascript:alert(1)' })).toThrow('description_bad_url');
  });

  it('keeps checkouts separate from requests and excludes missing or stale notification timestamps', () => {
    const row = { bookId: 'a', createdAt: '2026-11-30T20:00:00Z', preparedAt: '2026-12-01T06:00:00Z', notification: { sentAt: '2026-12-01T07:00:00Z' }, issuedAt: '2026-12-01T08:30:00Z' };
    const second = { bookId: 'b', createdAt: '2026-12-01T05:00:00Z', preparedAt: '2026-12-01T06:00:00Z', notification: { sentAt: '2026-12-01T04:00:00Z' }, expiredAt: '2026-12-01T10:30:00Z' };
    const walkIn = { bookId: 'a', walkIn: true, issuedAt: '2026-12-02T08:00:00Z' };
    const read = { uid: 'synthetic', hundredId: 'h1', occurredAt: row.createdAt };
    const report = aggregateLibraryReport({
      reservations: [row, second], issues: [row, walkIn], returns: [], cancellations: [], expirations: [second],
      marks: [read, read], pending: [], confirmed: [], demand: [], upcoming: [], overdue: [],
      from: '2026-12-01', to: '2026-12-07', offset: '+05:00', bookInfo: (id) => ({ title: id }),
    });
    expect(report.totals).toMatchObject({ booked: 2, issued: 2, closed: 2, expired: 1, preparedExpired: 1, expiredShare: 0.5, marked: 1 });
    expect(report.topBookings[0].count).toBe(1);
    expect(report.topIssues[0].count).toBe(2);
    expect(report.delays).toEqual({ prepare: { samples: 2, minutes: 330 }, notify: { samples: 1, minutes: 60 }, collect: { samples: 1, minutes: 90 } });
    expect(report.weeks[0]).toMatchObject({ week: '2026-11-30', booked: 2, issued: 2 });
    expect(JSON.stringify(report)).not.toContain('synthetic');
  });
});
