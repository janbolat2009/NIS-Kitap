import { createHash, randomUUID } from 'node:crypto';
import { adminAuth, db } from '../admin.js';
import { getSchool } from '../settings.js';
import { mailConfig, sendLibraryMail, verificationReturnUrl } from './mail.js';
import { schoolDateLabel, schoolDay, schoolDayStart, shiftDay } from '../../../src/lib/schoolCalendar.js';

const coll = (name) => db().collection(name);
const jobs = () => coll('library_mail');
const ACTIVE = ['scheduled', 'retry', 'sending'];
const MAX_ATTEMPTS = 3;
const LEASE = 90_000;
const REMINDERS = {
  pickup: { status: 'ready', deadline: 'holdUntil', field: 'pickupReminder' },
  return: { status: 'issued', deadline: 'dueDate', field: 'returnReminder' },
};

export function reminderTime(deadline, offset) {
  if (!deadline || !Number.isFinite(Date.parse(deadline))) return null;
  const day = shiftDay(schoolDay(deadline, offset), -1);
  return { day, scheduledAt: schoolDayStart(day, offset), deadlineAt: Date.parse(deadline) };
}

function reminderRef(kind, entityId, deadline) {
  const key = createHash('sha256').update(`${entityId}:${deadline}`).digest('hex');
  return jobs().doc(`${kind}_${key}`);
}

function jobData(kind, uid, entityId, schedule, now) {
  return {
    kind, uid, entityId, deadlineAt: schedule.deadlineAt, schoolDay: schedule.day || '',
    scheduledAt: schedule.scheduledAt, nextAt: Math.max(now, schedule.scheduledAt),
    state: 'scheduled', attempts: 0, updatedAt: now,
  };
}

function noticeStatus(id, job) {
  const { state, attempts, scheduledAt, nextAt, updatedAt } = job;
  return { jobId: id, state, attempts, scheduledAt, nextAt, updatedAt };
}

export async function readReminderPlan(tx, kind, reservation, school, now = Date.now()) {
  const schema = REMINDERS[kind];
  const deadline = reservation[schema.deadline];
  const schedule = reminderTime(deadline, school.utcOffset);
  if (!schedule || schedule.deadlineAt <= now || schoolDay(now, school.utcOffset) > schedule.day) return null;
  const ref = reminderRef(kind, reservation.id, deadline);
  const before = await tx.get(ref);
  const job = before.data() || jobData(kind, reservation.uid, reservation.id, schedule, now);
  return { ref, job, create: !before.exists, field: schema.field, status: noticeStatus(ref.id, job) };
}

export function writeReminderPlan(tx, plan) {
  if (plan?.create) tx.create(plan.ref, plan.job);
  return plan ? { [plan.field]: plan.status } : {};
}

export function scheduleOfferNotice(tx, ticket, now) {
  const ref = jobs().doc(`offer_${ticket.ticketId}`);
  tx.create(ref, { ...jobData('offer', ticket.uid, ticket.id, { scheduledAt: now, deadlineAt: ticket.offerUntil }, now), ticketId: ticket.ticketId });
  return ref.id;
}

function sourceRef(job) {
  return coll(job.kind === 'offer' ? 'book_waitlist' : 'reservations').doc(job.entityId);
}

function liveSource(job, source, now, offset) {
  if (!source || source.uid !== job.uid || job.deadlineAt <= now) return false;
  if (job.kind === 'offer') return source.status === 'offered' && source.ticketId === job.ticketId && source.offerUntil === job.deadlineAt;
  const schema = REMINDERS[job.kind];
  if (!schema || source.status !== schema.status || Date.parse(source[schema.deadline]) !== job.deadlineAt) return false;
  return schoolDay(now, offset) === reminderTime(source[schema.deadline], offset)?.day;
}

function writeResult(tx, ref, source, job, patch) {
  const result = { ...job, ...patch };
  tx.update(ref, patch);
  const field = job.kind === 'offer' ? 'offerMail' : REMINDERS[job.kind].field;
  if (source.exists && source.get(`${field}.jobId`) === ref.id) {
    tx.update(source.ref, { [field]: noticeStatus(ref.id, result) });
  }
}

const COPY = {
  kz: {
    offer: 'Кітапты брондау кезегіңіз келді', pickup: 'Дайын кітапты алу мерзімі жақындады', return: 'Кітапты қайтару мерзімі жақындады',
    intro: { offer: 'Кітапты брондау кезегіңіз келді. Ұсынысты жеке кабинетте растаңыз.', pickup: 'Дайын кітапты белгіленген мерзімге дейін алып кетіңіз.', return: 'Кітапты белгіленген мерзімге дейін кітапханаға қайтарыңыз.' },
    deadline: 'Соңғы мерзім', place: 'Алу орны', appointment: 'Келісілген уақыт', account: 'Жеке кабинет',
  },
  ru: {
    offer: 'Подошла очередь на книгу', pickup: 'Скоро истекает срок получения книги', return: 'Скоро срок возврата книги',
    intro: { offer: 'Подтвердите предложение в личном кабинете, чтобы забронировать экземпляр.', pickup: 'Заберите подготовленную книгу до указанного срока.', return: 'Верните книгу в библиотеку до указанного срока.' },
    deadline: 'Срок', place: 'Место выдачи', appointment: 'Согласованное время', account: 'Личный кабинет',
  },
  en: {
    offer: 'A copy is available for you', pickup: 'Your pickup deadline is approaching', return: 'Your book is due soon',
    intro: { offer: 'Accept the offer in your account to reserve the copy.', pickup: 'Pick up your prepared book by the deadline.', return: 'Return the book to the library by the deadline.' },
    deadline: 'Deadline', place: 'Pickup location', appointment: 'Scheduled pickup', account: 'My account',
  },
};

export function renderLibraryNotice(job, source, locale, offset, siteUrl = 'https://www.niskitap.site') {
  const lang = Object.hasOwn(COPY, locale) ? locale : 'kz';
  const copy = COPY[lang];
  const book = (source.bookTitle || source.title || '').replace(/[\r\n]/g, ' ');
  const deadline = schoolDateLabel(job.deadlineAt, offset, lang, { time: true });
  const pickup = job.kind === 'pickup' ? source.pickup : null;
  const pickupDay = pickup?.date && schoolDateLabel(schoolDayStart(pickup.date, offset), offset, lang);
  const lines = [
    copy.intro[job.kind], book, `${copy.deadline}: ${deadline}`,
    pickupDay && pickup.from && pickup.to ? `${copy.appointment}: ${pickupDay}, ${pickup.from}–${pickup.to}` : '',
    pickup?.place ? `${copy.place}: ${pickup.place}` : '',
    `${copy.account}: ${siteUrl}/profile?tab=loans`,
  ];
  return { subject: `NIS Kitap · ${copy[job.kind]} · ${book}`, text: lines.filter(Boolean).join('\n') };
}

// Once SMTP is contacted, only an explicit transient refusal or a failure
// before the SMTP transaction can be retried. A timeout after DATA is ambiguous.
function refusal(error) {
  const response = Number(error?.responseCode || 0);
  if (response >= 400 && response < 500) return 'retry';
  if (response >= 500) return 'failed';
  if (['EDNS', 'ECONNECTION', 'ECONNREFUSED', 'EAUTH', 'ENOTFOUND', 'mail_not_configured'].includes(error?.code)
      || ['CONN', 'AUTH'].includes(error?.command)) return 'retry';
  return 'unknown';
}

export async function processLibraryNotice(jobId, { now = () => Date.now(), send = sendLibraryMail, offset } = {}) {
  const utcOffset = offset || (await getSchool()).utcOffset;
  const ref = jobs().doc(jobId);
  const lease = randomUUID();
  const begun = now();
  const claimed = await db().runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data();
    if (!job || !ACTIVE.includes(job.state) || job.nextAt > begun) return null;
    const source = await tx.get(sourceRef(job));
    if (job.state === 'sending') {
      writeResult(tx, ref, source, job, { state: 'unknown', lease: '', updatedAt: begun });
      return null;
    }
    if (!liveSource(job, source.data(), begun, utcOffset)) {
      // An administrative time-zone correction may move the reminder to a future school day.
      const deadline = REMINDERS[job.kind] && source.get(REMINDERS[job.kind].deadline);
      const schedule = reminderTime(deadline, utcOffset);
      if (schedule && source.get('status') === REMINDERS[job.kind].status
          && job.deadlineAt === schedule.deadlineAt && schedule.scheduledAt > begun) {
        writeResult(tx, ref, source, job, { schoolDay: schedule.day, scheduledAt: schedule.scheduledAt, nextAt: schedule.scheduledAt, updatedAt: begun });
      } else writeResult(tx, ref, source, job, { state: 'skipped', updatedAt: begun });
      return null;
    }
    const patch = { state: 'sending', attempts: job.attempts + 1, nextAt: begun + LEASE, lease, updatedAt: begun };
    if (job.kind !== 'offer') patch.schoolDay = schoolDay(begun, utcOffset);
    writeResult(tx, ref, source, job, patch);
    return { ...job, ...patch };
  });
  if (!claimed) return 'ignored';

  let state;
  try {
    const [profile, user] = await Promise.all([
      coll('profiles').doc(claimed.uid).get(),
      adminAuth().getUser(claimed.uid).catch((error) => {
        if (error.code === 'auth/user-not-found') return null;
        throw error;
      }),
    ]);
    const source = await sourceRef(claimed).get();
    const to = user?.emailVerified && !user.disabled ? String(user.email || '').trim() : '';
    if (!liveSource(claimed, source.data(), now(), utcOffset)) state = 'skipped';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) state = 'failed';
    else {
      const siteUrl = new URL(verificationReturnUrl() || 'https://www.niskitap.site').origin;
      const message = renderLibraryNotice(claimed, source.data(), profile.get('locale'), utcOffset, siteUrl);
      const receipt = await send({ ...message, to, messageId: `<${jobId}@${new URL(siteUrl).hostname}>` });
      state = receipt?.accepted?.length && !receipt?.rejected?.length ? 'accepted' : 'failed';
    }
  } catch (error) {
    state = refusal(error);
  }
  const at = now();
  const retryAt = at + 30 * 60_000 * claimed.attempts;
  if (state === 'retry' && (claimed.attempts >= MAX_ATTEMPTS || retryAt >= claimed.deadlineAt
      || (claimed.kind !== 'offer' && schoolDay(retryAt, utcOffset) !== claimed.schoolDay))) state = 'failed';

  await db().runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data();
    if (!job || job.state !== 'sending' || job.lease !== lease) return;
    const source = await tx.get(sourceRef(job));
    writeResult(tx, ref, source, job, {
      state, lease: '', nextAt: state === 'retry' ? retryAt : at, updatedAt: at,
    });
  });
  return state;
}

export async function sendDueLibraryNotices(ids) {
  if (!ids?.length || !mailConfig().configured || process.env.LIBRARY_MAIL_PAUSED === 'true') return;
  const school = await getSchool();
  await Promise.allSettled(ids.slice(0, 2).map((id) => processLibraryNotice(id, { offset: school.utcOffset })));
}

export async function backfillDueReminders(school, now, limit = 40) {
  const tomorrow = shiftDay(schoolDay(now, school.utcOffset), 1);
  const from = new Date(schoolDayStart(tomorrow, school.utcOffset)).toISOString();
  const to = new Date(schoolDayStart(shiftDay(tomorrow, 1), school.utcOffset)).toISOString();
  const totals = await Promise.all(Object.entries(REMINDERS).map(async ([kind, schema]) => {
    const query = coll('reservations').where('status', '==', schema.status)
      .where(schema.deadline, '>=', from).where(schema.deadline, '<', to).orderBy(schema.deadline)
      .select(schema.field, schema.deadline).limit(80);
    const candidates = [];
    let cursor;
    let scanned = 0;
    for (let i = 0; i < 4 && candidates.length < limit; i++) {
      const snapshot = await (cursor ? query.startAfter(cursor) : query).get();
      scanned += snapshot.size;
      candidates.push(...snapshot.docs.filter((snap) => !snap.get(`${schema.field}.jobId`)).slice(0, limit - candidates.length));
      if (snapshot.size < 80) break;
      cursor = snapshot.docs.at(-1);
    }
    const results = await Promise.allSettled(candidates.map((snap) => db().runTransaction(async (tx) => {
      const current = await tx.get(snap.ref);
      if (current.get('status') !== schema.status || current.get(`${schema.field}.jobId`)
          || reminderTime(current.get(schema.deadline), school.utcOffset)?.day !== schoolDay(now, school.utcOffset)) return 0;
      const plan = await readReminderPlan(tx, kind, { id: current.id, ...current.data() }, school, now);
      if (!plan) return 0;
      tx.update(current.ref, writeReminderPlan(tx, plan));
      return plan.create ? 1 : 0;
    })));
    return {
      scheduled: results.filter((result) => result.status === 'fulfilled' && result.value).length,
      errors: results.filter((result) => result.status === 'rejected').length,
      scanned,
    };
  }));
  return Object.fromEntries(['scheduled', 'errors', 'scanned'].map((key) => [key, totals.reduce((sum, row) => sum + row[key], 0)]));
}

export async function runLibraryNotices(school, { send = sendLibraryMail, budgetMs = 12_000, limit = 18 } = {}) {
  if (process.env.LIBRARY_MAIL_PAUSED === 'true') return { selected: 0, outcomes: {}, paused: true };
  const now = Date.now();
  const snap = await jobs().where('state', 'in', ACTIVE).where('nextAt', '<=', now).orderBy('nextAt').limit(limit).get();
  const outcomes = {};
  for (let i = 0; i < snap.docs.length && Date.now() - now < budgetMs; i += 6) {
    const round = await Promise.allSettled(snap.docs.slice(i, i + 6)
      .map((doc) => processLibraryNotice(doc.id, { send, offset: school.utcOffset })));
    for (const result of round) {
      const status = result.status === 'fulfilled' ? result.value : 'error';
      outcomes[status] = (outcomes[status] || 0) + 1;
    }
  }
  return { selected: snap.size, outcomes };
}
