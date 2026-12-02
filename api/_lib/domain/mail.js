// Pickup e-mail to the reader («книга подготовлена»).
//
// Sender: only the SMTP account configured on the server (SMTP_USER). Another
// From address is used only when MAIL_FROM is set AND MAIL_FROM_VERIFIED=true,
// i.e. the tech admin confirmed that the mail provider verified that address or
// domain. The sender is never taken from a librarian's profile or the request.
//
// The letter contains: first name, title, author, reservation code, pickup date,
// time window, place and the deadline to cancel / the end of the hold.
// No class, e-mail of other people or any other personal data.
import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { db, adminAuth } from '../admin.js';
import { fail, id as idParam } from '../http.js';
import { audit } from '../audit.js';
import { assertNotSelf } from '../auth.js';
import { formatPickupLocal, pickupMessageData, renderPickupMessages } from '../../../src/lib/pickupMessage.js';

const coll = (name) => db().collection(name);

function addressOf(value) {
  const m = /<([^>]+)>/.exec(String(value || ''));
  return (m ? m[1] : String(value || '')).trim().toLowerCase();
}
function domainOf(address) {
  return String(address || '').split('@')[1] || '';
}
export function maskEmail(email) {
  const [user, domain] = String(email || '').split('@');
  if (!domain) return '';
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, user.length - 2))}@${domain}`;
}

export function mailConfig(env = process.env) {
  const host = String(env.SMTP_HOST || '').trim();
  const port = Number(env.SMTP_PORT);
  const user = String(env.SMTP_USER || '').trim();
  const pass = env.SMTP_PASS || '';
  const problems = [];
  if (!host) problems.push('SMTP_HOST is not set');
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('SMTP_PORT is invalid or missing');
  if (!user) problems.push('SMTP_USER is not set');
  if (!pass) problems.push('SMTP_PASS is not set');
  const name = String(env.MAIL_FROM_NAME || 'Библиотека NIS Kitap').replace(/[<>"\r\n]/g, '').slice(0, 60);
  let fromAddress = user.toLowerCase();
  if (env.MAIL_FROM) {
    const wanted = addressOf(env.MAIL_FROM);
    if (wanted !== fromAddress) {
      if (env.MAIL_FROM_VERIFIED === 'true' && validAddress(wanted)) fromAddress = wanted;
      else problems.push('The alternate MAIL_FROM is invalid or unverified. The SMTP account is used as the sender.');
    }
  }
  if (user && !validAddress(fromAddress)) problems.push('The sender address is invalid');
  const candidateReplyTo = addressOf(env.MAIL_REPLY_TO);
  const replyTo = validAddress(candidateReplyTo) ? candidateReplyTo : '';
  return {
    configured: Boolean(host && user && pass && validAddress(fromAddress) && Number.isInteger(port) && port > 0 && port <= 65535),
    host,
    port,
    secure: port === 465,
    user,
    pass,
    from: fromAddress ? `"${name}" <${fromAddress}>` : '',
    fromAddress,
    fromDomain: domainOf(fromAddress),
    replyTo,
    problems,
  };
}

function validAddress(value) {
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(value);
}

export function verificationReturnUrl(env = process.env) {
  try {
    const url = new URL(env.SITE_URL || 'https://www.niskitap.site');
    const emulatorLoopback = env.FIREBASE_AUTH_EMULATOR_HOST && ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(emulatorLoopback && url.protocol === 'http:')) return '';
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return '';
    return new URL('/profile?emailVerification=1', url).href;
  } catch {
    return '';
  }
}

function transporter(cfg) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 6500,
    greetingTimeout: 5500,
    socketTimeout: 8500,
  });
}

export function sendLibraryMail(message) {
  const cfg = mailConfig();
  if (!cfg.configured) fail(503, 'mail_not_configured');
  return transporter(cfg).sendMail({ ...message, from: cfg.from, replyTo: cfg.replyTo || undefined });
}

// Status for the tech admin: is sending set up, from which address, does the
// server accept our login (no letter is sent).
export async function mailStatus({ verify = (cfg) => transporter(cfg).verify(), includeRecent = false } = {}) {
  const cfg = mailConfig();
  const returnUrl = verificationReturnUrl();
  const out = {
    configured: cfg.configured, from: maskEmail(cfg.fromAddress), fromDomain: cfg.fromDomain,
    replyTo: maskEmail(cfg.replyTo), host: cfg.host, port: cfg.configured ? cfg.port : null,
    returnUrl, siteUrlSource: process.env.SITE_URL ? 'environment' : 'default',
    problems: [...cfg.problems, ...(!returnUrl ? ['SITE_URL is invalid'] : [])], verified: false,
  };
  const [connection, stats] = await Promise.allSettled([
    cfg.configured ? verify(cfg) : false,
    includeRecent ? recentVerificationMail() : null,
  ]);
  if (connection.status === 'fulfilled') out.verified = connection.value === true;
  else out.error = ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'EDNS', 'ESOCKET', 'ETLS'].includes(connection.reason?.code) ? connection.reason.code : 'verify_failed';
  if (stats.status === 'fulfilled' && stats.value) out.verification24h = stats.value;
  return out;
}

async function recentVerificationMail() {
  const rows = await coll('verification_mail').where('lastAt', '>=', Date.now() - 86400_000).select('status').limit(501).get();
  const counts = { accepted: 0, rejected: 0, failed: 0, sending: 0 };
  for (const row of rows.docs.slice(0, 500)) {
    if (Object.hasOwn(counts, row.get('status'))) counts[row.get('status')] += 1;
  }
  return { ...counts, capped: rows.size > 500 };
}

// ---------- templates ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LOCALES = { ru: 'ru-RU', kz: 'kk-KZ', en: 'en-GB' };

function fmtDate(iso, locale, tz) {
  return new Date(iso).toLocaleDateString(LOCALES[locale] || 'ru-RU', { timeZone: tz, day: 'numeric', month: 'long', weekday: 'long' });
}
function fmtDateTime(iso, locale, tz) {
  return new Date(iso).toLocaleString(LOCALES[locale] || 'ru-RU', { timeZone: tz, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

const TEXT = {
  ru: {
    subject: (d) => `Книга «${d.title}» ждёт вас в библиотеке — бронь ${d.code}`,
    hello: (d) => `Здравствуйте, ${d.name}!`,
    body: (d) => `Книга «${d.title}» (${d.author}) подготовлена для вас. Забрать её можно ${d.date} с ${d.from} до ${d.to}: ${d.place}.`,
    code: 'Номер бронирования',
    holdUntil: 'Бронь действует до',
    cancel: (d) => `Если вы не сможете прийти, отмените бронь в личном кабинете до ${d.cancelBefore}.`,
    cabinet: 'Открыть личный кабинет',
    footer: 'Это письмо отправлено автоматически сервисом школьной библиотеки NIS Kitap. Отвечать на него не нужно.',
  },
  kz: {
    subject: (d) => `«${d.title}» кітабы кітапханада сізді күтуде — бронь ${d.code}`,
    hello: (d) => `Сәлеметсіз бе, ${d.name}!`,
    body: (d) => `«${d.title}» (${d.author}) кітабы сізге дайындалды. Оны ${d.date} күні ${d.from}–${d.to} аралығында алуға болады: ${d.place}.`,
    code: 'Брондау нөмірі',
    holdUntil: 'Бронь жарамды',
    cancel: (d) => `Келе алмасаңыз, брондауды жеке кабинетте ${d.cancelBefore} дейін болдырмаңыз.`,
    cabinet: 'Жеке кабинетті ашу',
    footer: 'Бұл хат NIS Kitap мектеп кітапханасы сервисінен автоматты түрде жіберілді. Жауап берудің қажеті жоқ.',
  },
  en: {
    subject: (d) => `“${d.title}” is waiting for you at the library — reservation ${d.code}`,
    hello: (d) => `Hello, ${d.name}!`,
    body: (d) => `The book “${d.title}” by ${d.author} is ready for you. You can pick it up on ${d.date} between ${d.from} and ${d.to}: ${d.place}.`,
    code: 'Reservation number',
    holdUntil: 'Reservation valid until',
    cancel: (d) => `If you can't come, please cancel the reservation in your account before ${d.cancelBefore}.`,
    cabinet: 'Open my account',
    footer: 'This message was sent automatically by the NIS Kitap school library service. No reply is needed.',
  },
};

export function renderPickupEmail(locale, data, { siteUrl = 'https://www.niskitap.site', timeZone = 'Asia/Almaty' } = {}) {
  const lang = TEXT[locale] ? locale : 'ru';
  const T = TEXT[lang];
  const d = {
    name: data.name,
    title: data.title,
    author: data.author || '—',
    code: data.code,
    date: Number.isFinite(data.offset) ? formatPickupLocal(data.pickupStart, data.offset, lang) : fmtDate(data.pickupStart, lang, timeZone),
    from: data.from,
    to: data.to,
    place: data.place,
    cancelBefore: Number.isFinite(data.offset) ? formatPickupLocal(data.cancelBefore, data.offset, lang, { withTime: true }) : fmtDateTime(data.cancelBefore, lang, timeZone),
    holdUntil: Number.isFinite(data.offset) ? formatPickupLocal(data.holdUntil, data.offset, lang, { withTime: true }) : fmtDateTime(data.holdUntil, lang, timeZone),
  };
  const cabinetUrl = `${siteUrl.replace(/\/$/, '')}/profile`;
  const text = [
    T.hello(d), '', T.body(d), '', `${T.code}: ${d.code}`, `${T.holdUntil}: ${d.holdUntil}`, '', T.cancel(d), '', `${T.cabinet}: ${cabinetUrl}`, '', '—', T.footer,
  ].join('\n');
  const e = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, esc(v)]));
  const html = `<!doctype html><html lang="${lang === 'kz' ? 'kk' : lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(T.subject(d))}</title></head>
<body style="margin:0;background:#f4f1ea;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1d2433">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ea;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #e4ddd0">
<tr><td style="padding:28px 28px 8px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#7a6a4f">NIS Kitap</td></tr>
<tr><td style="padding:0 28px 8px;font-size:20px;font-weight:700;line-height:1.3">${esc(T.hello(d))}</td></tr>
<tr><td style="padding:0 28px 20px;font-size:16px;line-height:1.6">${esc(T.body(d))}</td></tr>
<tr><td style="padding:0 28px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7f1;border:1px solid #ece4d6;border-radius:10px">
<tr><td style="padding:14px 16px;font-size:14px;color:#5b5446">${esc(T.code)}</td><td style="padding:14px 16px;font-size:16px;font-weight:700;text-align:right;font-family:Menlo,Consolas,monospace">${e.code}</td></tr>
<tr><td style="padding:0 16px 14px;font-size:14px;color:#5b5446">${esc(T.holdUntil)}</td><td style="padding:0 16px 14px;font-size:14px;text-align:right">${e.holdUntil}</td></tr>
</table></td></tr>
<tr><td style="padding:0 28px 20px;font-size:15px;line-height:1.6">${esc(T.cancel(d))}</td></tr>
<tr><td style="padding:0 28px 28px"><a href="${esc(cabinetUrl)}" style="display:inline-block;background:#1f3a5f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:15px">${esc(T.cabinet)}</a></td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #efe8dc;font-size:12px;line-height:1.5;color:#8a8170">${esc(T.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: T.subject(d), text, html };
}

// ---------- send ----------
const SENDING_TIMEOUT_MS = 2 * 60 * 1000;

export async function pickupMessages(actor, reservationId) {
  const snap = await coll('reservations').doc(idParam(reservationId, 'reservationId')).get();
  if (!snap.exists) fail(404, 'not_found');
  assertNotSelf(actor, snap.get('uid'));
  const profile = await coll('profiles').doc(snap.get('uid')).get();
  const messages = renderPickupMessages({ id: snap.id, ...snap.data() }, Date.now(), profile.get('firstName') || '');
  if (!messages) fail(409, 'pickup_incomplete');
  return messages;
}

/**
 * Sends (or re-sends) the pickup e-mail of a prepared reservation. Never creates
 * a reservation. A second click while a letter is being sent is refused.
 */
export async function notifyReservation(actor, reservationId, { send } = {}) {
  const ref = coll('reservations').doc(idParam(reservationId, 'reservationId'));
  const cfg = mailConfig();
  if (!cfg.configured) fail(503, 'mail_not_configured');
  const claimId = randomUUID();

  const claim = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) fail(404, 'not_found');
    const r = { id: snap.id, ...snap.data() };
    assertNotSelf(actor, r.uid);
    if (r.status !== 'ready' || !r.pickup) fail(409, 'not_prepared');
    const n = r.notification || {};
    if (n.status === 'sending' && Date.now() - new Date(n.lastAttemptAt || 0).getTime() < SENDING_TIMEOUT_MS) fail(409, 'already_sending');
    const pSnap = await tx.get(coll('profiles').doc(r.uid));
    const profile = pSnap.exists ? pSnap.data() : {};
    const data = pickupMessageData(profile.firstName ? { ...r, userName: profile.firstName } : r);
    if (!data || Date.parse(data.holdUntil) <= Date.now()) fail(409, 'not_prepared');
    const now = new Date().toISOString();
    tx.update(ref, { notification: { ...n, claimId, status: 'sending', attempts: (Number(n.attempts) || 0) + 1, lastAttemptAt: now, lastAttemptBy: actor.uid } });
    return { r, profile, data };
  });

  const { r, profile, data } = claim;
  const to = String(profile.email || r.userEmail || '').toLowerCase();
  const locale = ['ru', 'kz', 'en'].includes(profile.locale) ? profile.locale : 'ru';
  const message = renderPickupEmail(locale, data, { siteUrl: process.env.SITE_URL || 'https://www.niskitap.site' });

  let result;
  try {
    const sender = send || ((msg) => transporter(cfg).sendMail(msg));
    const info = await sender({
      from: cfg.from,
      to,
      replyTo: cfg.replyTo || undefined,
      subject: message.subject,
      text: message.text,
      html: message.html,
      headers: { 'X-NIS-Kitap-Reservation': r.code || r.id },
    });
    const rejected = Array.isArray(info?.rejected) ? info.rejected : [];
    result = rejected.length || !info?.accepted?.length
      ? { status: 'failed', error: 'recipient_rejected' }
      : { status: 'sent', messageId: String(info?.messageId || '').slice(0, 200) };
  } catch (err) {
    result = { status: 'failed', error: ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'EDNS', 'ESOCKET', 'ETLS', 'EENVELOPE'].includes(err.code) ? err.code : 'send_failed' };
  }

  const now = new Date().toISOString();
  const notification = {
    ...(r.notification || {}),
    claimId: '',
    status: result.status,
    attempts: (Number(r.notification?.attempts) || 0) + 1,
    lastAttemptAt: now,
    lastAttemptBy: actor.uid,
    to: maskEmail(to),
    locale,
    ...(result.status === 'sent' ? { sentAt: now, messageId: result.messageId, error: '' } : { error: result.error }),
  };
  await db().runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (current.get('notification.claimId') === claimId) tx.update(ref, { notification, updatedAt: now });
    tx.set(coll('mail_log').doc(), {
      reservationId: ref.id, template: 'pickup_ready', locale, to: maskEmail(to), status: result.status,
      messageId: result.messageId || '', error: result.error || '', by: actor.uid, at: now,
    });
    audit(tx, actor, `pickup_email_${result.status}`, 'reservations', ref.id, null, { attempt: notification.attempts, error: result.error || '' });
  });
  return { id: ref.id, notification };
}

// ---------- e-mail verification ----------
// Firebase's own verification letter comes from a firebaseapp.com address and is
// often held by school mail filters. Here the link is created by Firebase Admin and
// the letter is sent by this server through the same SMTP account as the pickup mail.
const VERIFY_TEXT = {
  ru: {
    subject: 'Подтвердите почту для NIS Kitap',
    hello: 'Здравствуйте!',
    body: 'Чтобы активировать аккаунт школьной библиотеки NIS Kitap, подтвердите адрес электронной почты.',
    button: 'Подтвердить почту',
    ignore: 'Если вы не регистрировались в NIS Kitap, просто проигнорируйте это письмо.',
  },
  kz: {
    subject: 'NIS Kitap үшін поштаңызды растаңыз',
    hello: 'Сәлеметсіз бе!',
    body: 'NIS Kitap мектеп кітапханасының аккаунтын белсендіру үшін электрондық поштаңызды растаңыз.',
    button: 'Поштаны растау',
    ignore: 'Егер NIS Kitap-та тіркелмеген болсаңыз, бұл хатты елемеңіз.',
  },
  en: {
    subject: 'Confirm your e-mail for NIS Kitap',
    hello: 'Hello!',
    body: 'To activate your NIS Kitap school library account, please confirm your e-mail address.',
    button: 'Confirm e-mail',
    ignore: 'If you did not sign up for NIS Kitap, you can ignore this message.',
  },
};
const VERIFY_COOLDOWN_MS = 60 * 1000;
const VERIFY_LOCK_MS = 2 * VERIFY_COOLDOWN_MS;
const VERIFY_DAILY_LIMIT = 5;

export function renderVerificationEmail(locale, link) {
  const lang = VERIFY_TEXT[locale] ? locale : 'ru';
  const T = VERIFY_TEXT[lang];
  const text = [T.hello, '', T.body, '', `${T.button}: ${link}`, '', T.ignore, '', '—', TEXT[lang].footer].join('\n');
  const html = `<!doctype html><html lang="${lang === 'kz' ? 'kk' : lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(T.subject)}</title></head>
<body style="margin:0;background:#f4f1ea;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1d2433">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ea;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #e4ddd0">
<tr><td style="padding:28px 28px 8px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#7a6a4f">NIS Kitap</td></tr>
<tr><td style="padding:0 28px 8px;font-size:20px;font-weight:700">${esc(T.hello)}</td></tr>
<tr><td style="padding:0 28px 20px;font-size:16px;line-height:1.6">${esc(T.body)}</td></tr>
<tr><td style="padding:0 28px 20px"><a href="${esc(link)}" style="display:inline-block;background:#1f3a5f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:15px">${esc(T.button)}</a></td></tr>
<tr><td style="padding:0 28px 20px;font-size:14px;line-height:1.6;color:#5b5446">${esc(T.ignore)}</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #efe8dc;font-size:12px;line-height:1.5;color:#8a8170">${esc(TEXT[lang].footer)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: T.subject, text, html };
}

/**
 * Sends a verification letter to the signed-in user's own address (the address in
 * the token, never one from the request). Returns { status: 'sent' | 'already_verified' }.
 */
export async function sendMyVerificationEmail(actor, input = {}, { send } = {}) {
  if (!actor.email) fail(400, 'no_email');
  const user = await adminAuth().getUser(actor.uid);
  if (user.disabled || user.email?.trim().toLowerCase() !== actor.email) fail(401, 'invalid_token');
  if (user.emailVerified) return { status: 'already_verified' };
  const cfg = mailConfig();
  const returnUrl = verificationReturnUrl();
  if (!cfg.configured || !returnUrl) fail(503, 'mail_not_configured');

  const cooldownRef = coll('verification_mail').doc(actor.uid);
  const requestId = randomUUID();
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const claim = { requestId, lastAt: now, status: 'sending', day };
  await db().runTransaction(async (tx) => {
    const last = (await tx.get(cooldownRef)).data() || {};
    const lastAt = last.lastAt || Date.parse(last.sentAt || '') || 0;
    const wait = (last.status === 'sending' ? VERIFY_LOCK_MS : VERIFY_COOLDOWN_MS) - (now - lastAt);
    const count = last.day === day ? last.count : 0;
    if (wait > 0) fail(429, 'too_soon', { retryAfter: Math.ceil(wait / 1000) });
    if (count >= VERIFY_DAILY_LIMIT) fail(429, 'verification_daily_limit');
    tx.set(cooldownRef, { ...claim, count: count + 1 });
  });

  let status = 'failed';
  let stage = 'link';
  let messageId = '';
  try {
    const link = await adminAuth().generateEmailVerificationLink(actor.email, { url: returnUrl });
    const profile = await coll('profiles').doc(actor.uid).get();
    const locale = [input.locale, profile.data()?.locale].find((lang) => Object.hasOwn(VERIFY_TEXT, lang)) || 'ru';
    const message = renderVerificationEmail(locale, link);
    stage = 'smtp';
    const sender = send || ((msg) => transporter(cfg).sendMail(msg));
    const info = await sender({
      from: cfg.from,
      to: actor.email,
      replyTo: cfg.replyTo || undefined,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    if (info?.accepted?.length && !info?.rejected?.length) {
      status = 'accepted';
      messageId = String(info.messageId || '').replace(/[\r\n]/g, '').slice(0, 180);
    } else status = 'rejected';
  } catch (err) {
    if (stage === 'smtp' && (err.rejected?.length || (Number(err.responseCode) >= 400 && ['RCPT TO', 'DATA'].includes(err.command)))) status = 'rejected';
  }
  // Never retry SMTP because a write failed after the relay already accepted the letter.
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(cooldownRef);
    if (snap.get('requestId') === requestId) tx.update(cooldownRef, { status, stage, messageId, finishedAt: new Date().toISOString() });
  }).catch(() => console.warn('verification_mail_result_write_failed', { status, stage }));
  if (status !== 'accepted') fail(502, 'mail_failed');
  return { status: 'sent' };
}
