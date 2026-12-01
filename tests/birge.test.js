import { describe, it, expect } from 'vitest';
import {
  eligibility, applyReading, applyLoan, computeStats, personalSummary, trackBookId, isKazakh, recordId,
} from '../src/lib/birge.js';
import { OFFICIAL_PROGRAM } from '../src/lib/birgeOfficial.js';
import { PERMISSIONS } from '../src/lib/permissions.js';

const school = { currentAcademicYear: '2026-2027' };
const profile = (className, extra = {}) => ({ className, grade: Number(/^\d+/.exec(className)[0]), academicYear: '2026-2027', ...extra });
const actor = { uid: 'lib', role: 'librarian' };

describe('eligibility (grades 7–9, current year, students only)', () => {
  it('accepts grades 7, 8 and 9', () => {
    for (const c of ['7A', '8B', '9C']) expect(eligibility('student', profile(c), school).eligible).toBe(true);
  });
  it('refuses other grades, staff, missing or outdated class', () => {
    expect(eligibility('student', profile('10A'), school)).toMatchObject({ eligible: false, reason: 'grade' });
    expect(eligibility('student', profile('6A'), school).eligible).toBe(false);
    expect(eligibility('librarian', profile('8A'), school).reason).toBe('not_student');
    expect(eligibility('student', null, school).reason).toBe('no_profile');
    expect(eligibility('student', { className: '' }, school).reason).toBe('no_class');
    expect(eligibility('student', profile('8A', { academicYear: '2025-2026' }), school).reason).toBe('class_outdated');
  });
});

describe('official program', () => {
  it('has only Kazakh books, unique ids and months 1–12', () => {
    const ids = new Set();
    for (const b of OFFICIAL_PROGRAM) {
      expect(isKazakh(b.language)).toBe(true);
      expect(b.month).toBeGreaterThanOrEqual(1);
      expect(b.month).toBeLessThanOrEqual(12);
      expect(ids.has(b.id)).toBe(false);
      ids.add(b.id);
      expect(b.coverUrl.startsWith('https://')).toBe(true);
    }
  });
  it('tracks a book of the catalog under its catalog id (no duplicate book)', () => {
    const b = OFFICIAL_PROGRAM.find((x) => x.id === '2026-03');
    expect(trackBookId(b)).toBe('bk_16ef7e91');
    expect(trackBookId(OFFICIAL_PROGRAM.find((x) => x.id === '2025-02'))).toBe('h100_006');
    expect(trackBookId(OFFICIAL_PROGRAM.find((x) => x.id === '2026-01'))).toBe('nbo_2026-01');
  });
  it('rejects non-Kazakh languages', () => {
    expect(isKazakh('Русский')).toBe(false);
    expect(isKazakh('English')).toBe(false);
    expect(isKazakh('kk')).toBe(true);
  });
});

describe('reading status', () => {
  const at = '2026-10-01T10:00:00.000Z';
  it('a repeated click changes nothing (no duplicate history)', () => {
    const r = applyReading(null, 'reading', { actor, at });
    expect(r.startedAt).toBe(at);
    expect(applyReading(r, 'reading', { actor, at: '2026-10-02T00:00:00.000Z' })).toBeNull();
  });
  it('finishing keeps the first start date and sets the finish date once', () => {
    const r1 = applyReading(null, 'planned', { actor, at });
    const r2 = applyReading(r1, 'finished', { actor, at: '2026-10-05T00:00:00.000Z' });
    expect(r2.startedAt).toBe('2026-10-05T00:00:00.000Z');
    expect(r2.finishedAt).toBe('2026-10-05T00:00:00.000Z');
    const back = applyReading(r2, 'reading', { actor, at: '2026-10-06T00:00:00.000Z' });
    expect(back.finishedAt).toBeNull();
    expect(back.history).toHaveLength(3);
  });
  it('refuses unknown statuses', () => {
    expect(() => applyReading(null, 'done', { actor, at })).toThrow();
  });
});

describe('lending is separate from reading', () => {
  it('issue then return; a second issue while the book is out is refused', () => {
    let r = applyLoan({ readingStatus: 'finished' }, 'issue', { actor, at: '2026-10-01T00:00:00.000Z', reservationId: 'r1' });
    expect(r.loanStatus).toBe('issued');
    expect(r.readingStatus).toBe('finished'); // read but not returned yet
    expect(() => applyLoan(r, 'issue', { actor, at: '2026-10-02T00:00:00.000Z', reservationId: 'r2' })).toThrow('already_issued');
    expect(applyLoan(r, 'issue', { actor, at: '2026-10-02T00:00:00.000Z', reservationId: 'r1' })).toBeNull(); // same desk event twice
    r = applyLoan(r, 'return', { actor, at: '2026-10-10T00:00:00.000Z', reservationId: 'r1' });
    expect(r.loanStatus).toBe('returned');
    expect(applyLoan(r, 'return', { actor, at: '2026-10-11T00:00:00.000Z', reservationId: 'r1' })).toBeNull();
    expect(() => applyLoan(r, 'return', { actor, at: '2026-10-11T00:00:00.000Z' })).toThrow('not_issued');
    r = applyLoan(r, 'issue', { actor, at: '2026-11-01T00:00:00.000Z' }); // borrowed again
    expect(r.loans).toHaveLength(2);
  });
  it('a hand-over alone only puts the book in the plan', () => {
    expect(applyLoan(null, 'issue', { actor, at: '2026-10-01T00:00:00.000Z' }).readingStatus).toBe('planned');
  });
});

describe('statistics', () => {
  const books = [
    { id: 'a', bookId: 'A', title: 'Book A', author: 'X', year: 2026, month: 9 },
    { id: 'b', bookId: 'B', title: 'Book B', author: 'Y', year: 2026, month: 10 },
  ];
  const students = [
    { uid: 's1', name: 'One', className: '7A', grade: 7, shanyrakId: 'sh1', current: true },
    { uid: 's2', name: 'Two', className: '7A', grade: 7, shanyrakId: 'sh1', current: true },
    { uid: 's3', name: 'Three', className: '8B', grade: 8, shanyrakId: 'sh2', current: true },
    { uid: 's4', name: 'Four', className: '9C', grade: 9, shanyrakId: 'sh2', current: true },
  ];
  const rec = (uid, bookId, data) => ({ id: recordId(uid, bookId), uid, bookId, ...data });
  const records = [
    rec('s1', 'A', { readingStatus: 'finished', startedAt: '2026-09-02T00:00:00Z', finishedAt: '2026-09-20T00:00:00Z', loanStatus: 'returned', loans: [{ issuedAt: '2026-09-01T00:00:00Z', returnedAt: '2026-09-25T00:00:00Z' }] }),
    rec('s2', 'A', { readingStatus: 'finished', startedAt: '2026-09-03T00:00:00Z', finishedAt: '2026-10-02T00:00:00Z', loanStatus: 'issued', loans: [{ issuedAt: '2026-09-03T00:00:00Z', returnedAt: null }] }),
    rec('s3', 'A', { readingStatus: 'finished', finishedAt: '2026-10-03T00:00:00Z', loanStatus: 'none', loans: [] }),
    rec('s3', 'B', { readingStatus: 'reading', startedAt: '2026-10-04T00:00:00Z', loanStatus: 'none', loans: [] }),
    rec('s9', 'A', { readingStatus: 'finished', finishedAt: '2026-10-03T00:00:00Z' }), // not a 7–9 student → ignored
  ];
  const data = { books, students, records };

  it('separates unique participants, readings, unique titles and loans', () => {
    const { kpi } = computeStats(data, {});
    expect(kpi.students).toBe(4);
    expect(kpi.participants).toBe(3);
    expect(kpi.finished).toBe(3); // three students read book A
    expect(kpi.uniqueTitlesRead).toBe(1); // one title
    expect(kpi.issued).toBe(2);
    expect(kpi.returned).toBe(1);
    expect(kpi.notReturned).toBe(1);
    expect(kpi.reading).toBe(1);
    expect(kpi.completion).toBe(37.5); // 3 readings / (4 students × 2 books)
    expect(kpi.avgPerParticipant).toBe(1);
  });

  it('uses the date of each event for a period, not the creation date', () => {
    const sep = computeStats(data, { from: '2026-09-01', to: '2026-09-30' }).kpi;
    expect(sep.finished).toBe(1);
    expect(sep.issued).toBe(2);
    expect(sep.returned).toBe(1);
    const oct = computeStats(data, { from: '2026-10-01', to: '2026-10-31' }).kpi;
    expect(oct.finished).toBe(2);
    expect(oct.issued).toBe(0);
  });

  it('filters by grade, class, shanyrak, book and status together', () => {
    expect(computeStats(data, { grade: 7 }).kpi.finished).toBe(2);
    expect(computeStats(data, { className: '8B' }).kpi.participants).toBe(1);
    expect(computeStats(data, { shanyrakId: 'sh2' }).kpi.reading).toBe(1);
    expect(computeStats(data, { bookId: 'B' }).kpi.finished).toBe(0);
    expect(computeStats(data, { status: 'issued' }).kpi.participants).toBe(1);
  });

  it('builds class, book and month tables from the same records', () => {
    const s = computeStats(data, { year: 2026 });
    const a7 = s.classRows.find((c) => c.className === '7A');
    expect(a7).toMatchObject({ students: 2, participants: 2, finished: 2, notReturned: 1, participation: 100, completion: 50 });
    const nine = s.classRows.find((c) => c.className === '9C');
    expect(nine).toMatchObject({ participants: 0, finished: 0, completion: 0 });
    const bookA = s.bookRows.find((b) => b.bookId === 'A');
    expect(bookA).toMatchObject({ finished: 3, issued: 2, returned: 1, completionOfReceivers: 100 });
    expect(s.months).toHaveLength(12);
    expect(s.months.find((m) => m.month === '2026-10').finished).toBe(2);
  });

  it('handles no data without dividing by zero', () => {
    const s = computeStats({ books: [], students: [], records: [] }, {});
    expect(s.kpi).toMatchObject({ students: 0, participants: 0, completion: 0, avgPerParticipant: 0, participation: 0 });
  });

  it('keeps a student who changed class under the current class', () => {
    const moved = { ...data, students: data.students.map((s) => (s.uid === 's1' ? { ...s, className: '7B' } : s)) };
    const rows = computeStats(moved, {}).classRows;
    expect(rows.find((c) => c.className === '7B').finished).toBe(1);
  });

  it('personal summary counts only program books', () => {
    const mine = records.filter((r) => r.uid === 's3');
    const sum = personalSummary(mine, books.map((b) => ({ ...b, catalogBookId: b.bookId })));
    expect(sum).toMatchObject({ finished: 1, reading: 1, remaining: 1, total: 2, percent: 50, toReturn: 0 });
  });
});

describe('CSV export', () => {
  it('keeps text that looks like a formula from running in Excel, and numbers intact', async () => {
    const { toCsv } = await import('../src/lib/csv.js');
    const out = toCsv([{ a: '=HYPERLINK("x")', b: -5, c: 'Оқушы; А', d: '+7 700' }], [
      { key: 'a', label: 'a' }, { key: 'b', label: 'b' }, { key: 'c', label: 'c' }, { key: 'd', label: 'd' },
    ]);
    const row = out.split('\r\n')[1];
    expect(row.startsWith('"\'=HYPERLINK(""x"")"')).toBe(true);
    expect(row).toContain(',-5,');
    expect(row).toContain('"Оқушы; А"');
    expect(row.endsWith("'+7 700")).toBe(true);
  });
});

describe('API access', () => {
  it('only the program is public; records need a verified account or staff permission', async () => {
    const { routes } = await import('../api/v2/index.js');
    const birge = routes.filter((r) => r.path.includes('birge'));
    expect(birge.filter((r) => r.level === 'public').map((r) => r.path)).toEqual(['birge/program']);
    expect(birge.find((r) => r.path === 'birge/status').level).toBe('verified');
    for (const r of birge.filter((x) => x.path.startsWith('admin/'))) {
      expect(['public', 'user', 'verified']).not.toContain(r.level);
    }
    expect(PERMISSIONS['birge.view']).not.toContain('student');
    expect(PERMISSIONS['birge.manage']).not.toContain('student');
  }, 30000); // first import of the API loads firebase-admin
});
