import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { schoolDay, shiftDay } from '../../src/lib/schoolCalendar.js';

const RUN = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
const authBase = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1`;
const password = 'emulator-password-only';
let handler, database, admin, processNotice, backfillReminders, expireReservations;
const u = {};
const ids = {};

async function tokenFor(label, role) {
  const email = `test-${label}-${randomUUID().slice(0, 8)}@ast.nis.edu.kz`;
  const user = await admin.createUser({ email, password, emailVerified: true, displayName: 'Emulator Reader' });
  if (role) await database.collection('roles').doc(email).set({ role });
  const response = await fetch(`${authBase}/accounts:signInWithPassword?key=demo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  expect(response.ok).toBe(true);
  return { uid: user.uid, token: (await response.json()).idToken };
}

async function api(user, method, route, body) {
  const url = new URL(`http://localhost/api/v2/${route}`);
  let status, result;
  await handler({
    method, url: url.pathname + url.search,
    headers: user ? { authorization: `Bearer ${user.token}` } : {},
    body,
  }, {
    setHeader() {},
    status(code) { status = code; return this; },
    end(text) { result = text && JSON.parse(text); },
  });
  return { status, ...result };
}

const collection = (name) => database.collection(name);
const ticket = (user, bookId) => collection('book_waitlist').doc(`${user.uid}__${bookId}`);
const book = (bookId) => collection('inventory').doc(bookId);
const loan = (reservationId) => collection('reservations').doc(reservationId);
const join = (user, bookId, key = randomUUID()) => api(user, 'POST', `waitlist/${bookId}/join`, { requestKey: key });
const respond = (user, bookId, ticketId, action) => api(user, 'POST', `waitlist/${bookId}/${action}`, { ticketId });
const reserve = (user, bookId) => api(user, 'POST', 'reservations', { bookId, requestKey: randomUUID() });
const adjust = (bookId, total) => api(u.librarian, 'POST', `admin/inventory/${bookId}/adjust`, { total, reason: 'Expansion emulator test' });
const action = (reservation, verb, body = {}) => api(u.librarian, 'POST', `admin/reservations/${reservation}/${verb}`, body);

async function deniedRead(user, path) {
  const res = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents/${path}`, {
    headers: user ? { Authorization: `Bearer ${user.token}` } : {},
  });
  return res.status;
}

describe.skipIf(!RUN)('Library expansion with Firebase and server API', () => {
  beforeAll(async () => {
    vi.stubEnv('LIBRARY_MAIL_PAUSED', 'true');
    vi.stubEnv('CRON_SECRET', randomUUID());
    process.env.GCLOUD_PROJECT ||= 'demo-niskitap';
    const [adminSdk, router, catalog, notices, loans] = await Promise.all([
      import('../../api/_lib/admin.js'), import('../../api/v2/index.js'), import('../../src/lib/bookId.js'),
      import('../../api/_lib/domain/libraryNotices.js'), import('../../api/_lib/domain/loans.js'),
    ]);
    handler = router.default;
    admin = adminSdk.adminAuth();
    database = adminSdk.db();
    processNotice = notices.processLibraryNotice;
    backfillReminders = notices.backfillDueReminders;
    expireReservations = loans.expireAll;
    const rows = JSON.parse(readFileSync('public/data/books.json', 'utf8')).filter((book) => book.visible !== false && Number(book.copies) >= 2);
    [ids.queue, ids.fund, ids.mail, ids.expiry] = [70, 90, 100, 140].map((index) => catalog.getBookId(rows[index]));
    const names = ['owner', 'first', 'second', 'third', 'librarian'];
    const people = await Promise.all(names.map((name) => tokenFor(name, name === 'librarian' ? 'librarian' : undefined)));
    names.forEach((name, index) => { u[name] = people[index]; });
  }, 60_000);
  afterAll(() => vi.unstubAllEnvs());

  it('allocates FIFO on cancellation, refusal and expiry, and accepts the final offer exactly once', async () => {
    const id = ids.queue;
    expect((await adjust(id, 1)).status).toBe(200);
    const original = await reserve(u.owner, id);
    expect(original.status).toBe(200);
    const key = randomUUID();
    const first = await join(u.first, id, key);
    expect(first.data).toMatchObject({ status: 'waiting', position: 1 });
    const [again, second] = await Promise.all([join(u.first, id, key), join(u.second, id)]);
    expect(again.data.ticketId).toBe(first.data.ticketId);
    expect(second.data.position).toBe(2);
    expect((await join(u.owner, id)).error).toBe('already_reserved');
    expect((await api(null, 'GET', `waitlist/${id}`)).data).toEqual({ waiting: 2, offered: 0 });
    expect(await deniedRead(u.first, `book_waitlist/${u.first.uid}__${id}`)).toBe(403);
    expect((await api(u.first, 'GET', 'admin/waitlist')).status).toBe(403);

    expect((await api(u.owner, 'POST', `reservations/${original.data.id}/cancel`, {})).status).toBe(200);
    const offered = (await ticket(u.first, id).get()).data();
    expect(offered.status).toBe('offered');
    expect((await reserve(u.second, id)).error).toBe('waitlist_priority');
    expect((await book(id).get()).data()).toMatchObject({ total: 1, held: 1, issued: 0, available: 0 });
    expect((await api(u.second, 'GET', `me/waitlist?bookId=${id}`)).data[0].position).toBe(1);

    const mail = vi.fn(async () => ({ accepted: ['test'], rejected: [] }));
    const jobId = offered.offerMail.jobId;
    await Promise.all([processNotice(jobId, { send: mail }), processNotice(jobId, { send: mail })]);
    expect(mail).toHaveBeenCalledTimes(1);
    expect((await collection('library_mail').doc(jobId).get()).get('state')).toBe('accepted');
    expect(await deniedRead(u.first, `library_mail/${jobId}`)).toBe(403);

    expect((await respond(u.first, id, first.data.ticketId, 'leave')).data.status).toBe('left');
    expect((await respond(u.first, id, first.data.ticketId, 'leave')).data.status).toBe('left');
    expect((await ticket(u.second, id).get()).get('status')).toBe('offered');
    const third = await join(u.third, id);
    expect(third.data.position).toBe(1);
    await ticket(u.second, id).update({ offerUntil: Date.now() - 3000 });
    await collection('waitlist_books').doc(id).update({ nextExpiry: Date.now() - 3000 });
    const sweep = await api({ token: process.env.CRON_SECRET }, 'GET', 'cron/library-mail');
    expect(sweep.status).toBe(200);
    expect(sweep.data.taskErrors).toBe(0);
    expect(sweep.data.offers.expired).toBeGreaterThanOrEqual(1);
    expect((await ticket(u.second, id).get()).get('status')).toBe('expired');
    expect((await respond(u.second, id, second.data.ticketId, 'accept')).error).toBe('waitlist_expired');
    const pending = (await ticket(u.third, id).get()).data();
    expect(pending.status).toBe('offered');
    expect((await api(u.owner, 'POST', `waitlist/${id}/accept`, { ticketId: pending.ticketId })).status).toBe(404);
    const accepted = await Promise.all([1, 2].map(() => respond(u.third, id, third.data.ticketId, 'accept')));
    expect(accepted[0].data.status).toBe('accepted');
    expect(accepted[0].data.reservationId).toBe(accepted[1].data.reservationId);
    expect((await collection('reservations').where('bookId', '==', id).where('status', '==', 'requested').get()).size).toBe(1);
    expect((await book(id).get()).data()).toMatchObject({ total: 1, held: 1, issued: 0, available: 0 });
    expect(await processNotice(pending.offerMail.jobId, { send: mail })).toBe('ignored');
    expect((await collection('library_mail').doc(pending.offerMail.jobId).get()).get('state')).toBe('skipped');
    expect(mail).toHaveBeenCalledTimes(1);
  }, 50_000);

  it('promotes on a return, fund increase and ordinary reservation expiry', async () => {
    const id = ids.fund;
    await adjust(id, 1);
    const current = await reserve(u.owner, id);
    const issued = await action(current.data.id, 'issue', { loanDays: 2 });
    expect(issued.data.status).toBe('issued');
    await join(u.first, id);
    await join(u.second, id);
    expect((await action(current.data.id, 'return')).data.status).toBe('returned');
    expect((await ticket(u.first, id).get()).get('status')).toBe('offered');
    expect((await book(id).get()).data()).toMatchObject({ total: 1, held: 1, issued: 0 });
    expect((await adjust(id, 2)).data).toMatchObject({ total: 2, held: 2, issued: 0, available: 0 });
    expect((await ticket(u.second, id).get()).get('status')).toBe('offered');
    const staffView = await api(u.librarian, 'GET', `admin/waitlist?bookId=${id}`);
    expect(staffView.data.offered).toBe(2);
    expect(staffView.data.tickets.every((entry) => !('uid' in entry) && !('userEmail' in entry))).toBe(true);

    const expiring = ids.expiry;
    await adjust(expiring, 1);
    const hold = await reserve(u.owner, expiring);
    await join(u.first, expiring);
    await loan(hold.data.id).update({ holdUntil: new Date(Date.now() - 30_000).toISOString() });
    expect((await expireReservations()).expired).toBeGreaterThanOrEqual(1);
    expect((await loan(hold.data.id).get()).get('status')).toBe('expired');
    expect((await ticket(u.first, expiring).get()).get('status')).toBe('offered');
  }, 35_000);

  it('uses the saved deadline, limits retries and skips reminders after a status change', async () => {
    await adjust(ids.mail, 3);
    const held = await reserve(u.owner, ids.mail);
    const date = shiftDay(schoolDay(Date.now(), '+05:00'), 2);
    const ready = await action(held.data.id, 'prepare', { date, from: '14:00', to: '15:30', place: 'Emulator reading room' });
    expect(ready.data.pickupReminder.state).toBe('scheduled');
    const reminder = ready.data.pickupReminder;
    expect(schoolDay(reminder.scheduledAt, '+05:00')).toBe(shiftDay(schoolDay(ready.data.holdUntil, '+05:00'), -1));
    const failedOnce = vi.fn(async () => { throw Object.assign(new Error('test temporary refusal'), { responseCode: 451 }); });
    const sent = vi.fn(async () => ({ accepted: ['test'], rejected: [] }));
    expect(await processNotice(reminder.jobId, { now: () => reminder.nextAt + 1000, send: failedOnce })).toBe('retry');
    expect(failedOnce).toHaveBeenCalledTimes(1);
    const retry = (await collection('library_mail').doc(reminder.jobId).get()).data();
    expect(await processNotice(reminder.jobId, { now: () => retry.nextAt - 1, send: sent })).toBe('ignored');
    expect(await processNotice(reminder.jobId, { now: () => retry.nextAt + 1000, send: sent })).toBe('accepted');
    expect(await processNotice(reminder.jobId, { now: () => retry.nextAt + 2000, send: sent })).toBe('ignored');
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0].text).toContain('Emulator reading room');
    expect((await loan(held.data.id).get()).get('pickupReminder.state')).toBe('accepted');
    const repeated = await action(held.data.id, 'prepare', { date, from: '14:00', to: '15:30', place: 'Emulator reading room' });
    expect(repeated.data.pickupReminder).toMatchObject({ jobId: reminder.jobId, state: 'accepted' });
    const issued = await action(held.data.id, 'issue', { loanDays: 2 });
    expect(issued.data.returnReminder.state).toBe('scheduled');
    await action(held.data.id, 'return');
    const returnedJob = issued.data.returnReminder;
    expect(await processNotice(returnedJob.jobId, { now: () => returnedJob.nextAt + 1000, send: sent })).toBe('ignored');
    expect((await collection('library_mail').doc(returnedJob.jobId).get()).get('state')).toBe('skipped');
    expect(sent).toHaveBeenCalledTimes(1);

    const next = await reserve(u.second, ids.mail);
    const firstReady = await action(next.data.id, 'prepare', { date, from: '14:00', to: '15:30', place: 'Room A' });
    const changed = await action(next.data.id, 'prepare', { date: shiftDay(date, 1), from: '14:00', to: '15:30', place: 'Room B' });
    expect(changed.data.pickupReminder.jobId).not.toBe(firstReady.data.pickupReminder.jobId);
    await processNotice(firstReady.data.pickupReminder.jobId, { now: () => firstReady.data.pickupReminder.nextAt + 500, send: sent });
    expect((await collection('library_mail').doc(firstReady.data.pickupReminder.jobId).get()).get('state')).toBe('skipped');
    expect(sent).toHaveBeenCalledTimes(1);
    expect((await api(null, 'GET', 'cron/library-mail')).status).toBe(403);

    const legacy = collection('reservations').doc('legacy-expansion-mail');
    const now = Date.now();
    const tomorrow = shiftDay(schoolDay(now, '+05:00'), 1);
    await legacy.set({ uid: u.owner.uid, bookId: ids.mail, status: 'issued', dueDate: `${tomorrow}T11:00:00.000Z` });
    try {
      await backfillReminders({ utcOffset: '+05:00' }, now);
      const added = (await legacy.get()).get('returnReminder');
      expect(added).toMatchObject({ state: 'scheduled', scheduledAt: expect.any(Number) });
      await backfillReminders({ utcOffset: '+05:00' }, now);
      expect((await legacy.get()).get('returnReminder.jobId')).toBe(added.jobId);
      await collection('library_mail').doc(added.jobId).delete();
    } finally {
      await legacy.delete();
    }
  }, 35_000);

  it('keeps reading plans and annotation drafts private and publishes only a checked revision', async () => {
    const month = schoolDay(Date.now(), '+05:00').slice(0, 7);
    const plan = await api(u.owner, 'POST', 'me/reading-plan', { month, goal: 3, nextBookId: 'h100_005' });
    expect(plan.data).toMatchObject({ goals: { [month]: 3 }, nextBookId: 'h100_005' });
    expect((await api(u.owner, 'POST', 'me/reading-plan', { month, goal: 0 })).data.goals).toEqual({});
    expect((await api(u.second, 'GET', 'me/reading-plan')).data.nextBookId).toBe('');
    expect(await deniedRead(u.owner, `reading_plans/${u.owner.uid}`)).toBe(403);
    expect((await api(u.owner, 'POST', 'me/reading-plan', { month, goal: 25 })).status).toBe(400);

    const path = 'admin/hundred/h100_006/description';
    const pub = 'hundred/h100_006/description?locale=kz';
    await collection('hundred_descriptions').doc('h100_006').delete();
    const content = { action: 'save', revision: 0, language: 'kz', text: { kz: 'Эмуляторға арналған жасанды сипаттама. Бұл жарияланған дерек емес.' }, source: 'Test edition' };
    expect((await api(u.owner, 'POST', path, content)).status).toBe(403);
    expect((await api(u.librarian, 'POST', path, content)).data.state).toBe('draft');
    expect(await deniedRead(u.owner, 'hundred_descriptions/h100_006')).toBe(403);
    expect((await api(null, 'GET', pub)).data).toBeNull();
    expect((await api(u.librarian, 'POST', path, { action: 'publish', revision: 1 })).error).toBe('bad_transition');
    expect((await api(u.librarian, 'POST', path, { action: 'verify', revision: 1 })).data.state).toBe('verified');
    expect((await api(null, 'GET', pub)).data).toBeNull();
    expect((await api(u.librarian, 'POST', path, { action: 'publish', revision: 1 })).error).toBe('description_revision_changed');
    expect((await api(u.librarian, 'POST', path, { action: 'publish', revision: 2 })).data.state).toBe('published');
    expect((await api(null, 'GET', pub)).data).toMatchObject({ language: 'kz', source: 'Test edition', reviewedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    await api(u.librarian, 'POST', path, { ...content, revision: 3, text: { kz: 'Жарияланбаған екінші нұсқаның эмуляторлық мәтіні.' } });
    expect((await api(null, 'GET', pub)).data.text).toBe(content.text.kz);
  }, 25_000);

  it('serves bounded aggregate statistics and protects staff-only access', async () => {
    const today = schoolDay(Date.now(), '+05:00');
    const endpoint = `admin/library-statistics?from=${today}&to=${today}&book=${ids.fund}`;
    expect((await api(u.first, 'GET', endpoint)).status).toBe(403);
    const report = await api(u.librarian, 'GET', endpoint);
    expect(report.status).toBe(200);
    expect(report.data.totals).toMatchObject({ booked: 1, issued: 1, returned: 1, closed: 1, expired: 0 });
    expect(report.data.demand[0]).toMatchObject({ total: 2, offered: 2, available: 0 });
    expect(JSON.stringify(report.data)).not.toContain(u.owner.uid);
    expect(JSON.stringify(report.data)).not.toContain('@ast.nis.edu.kz');
    expect(report.data.readDocuments).toBeLessThan(1000);
    expect((await api(u.librarian, 'GET', `admin/library-statistics?from=2024-01-01&to=${today}`)).error).toBe('library_report_period');
    // An overdue timestamp is read independently of the period in which the copy was issued.
    const id = 'expired-international-synthetic';
    try {
      await loan(id).set({ uid: u.owner.uid, bookId: ids.mail, status: 'issued', dueDate: '2020-01-01T00:00:00.000Z' });
      const overdue = await api(u.librarian, 'GET', `admin/library-statistics?from=${today}&to=${today}&book=${ids.mail}`);
      expect(overdue.data.totals.overdue).toBe(1);
    } finally {
      await loan(id).delete();
    }
  }, 25_000);
});
