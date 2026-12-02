import { isValidPickup } from './loans.js';

const LOCALES = { ru: 'ru-RU', kz: 'kk-KZ', en: 'en-GB' };

export function pickupOffset(pickup) {
  if (!pickup?.date || !pickup.from || !pickup.start) return null;
  const offset = Date.parse(`${pickup.date}T${pickup.from}:00.000Z`) - Date.parse(pickup.start);
  return Number.isFinite(offset) && Math.abs(offset) <= 14 * 3600_000 ? offset : null;
}

export function formatPickupLocal(iso, offset, lang, { withTime = false } = {}) {
  const d = new Date(Date.parse(iso) + offset);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleString(LOCALES[lang] || LOCALES.ru, {
    timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  });
}

export function pickupMessageData(reservation) {
  const { pickup } = reservation || {};
  if (reservation?.status !== 'ready' || !pickup || !isValidPickup(pickup)) return null;
  const { date, from, to, place, start, end } = pickup;
  const offset = pickupOffset(pickup);
  const holdUntil = reservation.holdUntil;
  if (offset === null || Date.parse(end) + offset !== Date.parse(`${date}T${to}:00.000Z`)
      || !Number.isFinite(Date.parse(holdUntil)) || Date.parse(holdUntil) < Date.parse(end)) return null;
  const name = String(reservation.userName || '').trim().split(/\s+/)[0];
  const title = reservation.bookTitle || reservation.title;
  const code = reservation.code || reservation.id;
  if (!name || !title?.trim() || !code?.trim()) return null;
  return {
    name, title, author: reservation.bookAuthor || reservation.author, code,
    pickupStart: start, from, to, place, holdUntil, cancelBefore: reservation.cancelBefore || start, offset,
  };
}

export function renderPickupMessages(reservation, now = Date.now(), firstName = '') {
  const d = pickupMessageData(firstName ? { ...reservation, userName: firstName } : reservation);
  if (!d || Date.parse(d.holdUntil) <= now) return null;
  const name = String(firstName || reservation.userName).trim().toLowerCase();
  const email = String(reservation.userEmail || '').trim().toLowerCase();
  if (name.includes('@') || (!firstName && name === email.split('@')[0])) return null;
  const dates = (locale) => [
    formatPickupLocal(d.pickupStart, d.offset, locale),
    formatPickupLocal(d.holdUntil, d.offset, locale, { withTime: true }),
  ];
  const [dayKz, untilKz] = dates('kz');
  const [dayRu, untilRu] = dates('ru');
  return {
    kz: `Сәлеметсіз бе, ${d.name}! Сіз брондаған «${d.title}» кітабы дайын. Оны ${dayKz} күні ${d.from}–${d.to} аралығында мына жерден ала аласыз: ${d.place}. Брондау нөмірі: ${d.code}. Кітап сізді ${untilKz} дейін күтеді. Келе алмасаңыз, жеке кабинетте брондауды тоқтатуыңызды сұраймыз. Құрметпен, NIS Kitap кітапханасы.`,
    ru: `Здравствуйте, ${d.name}! Книга «${d.title}», которую вы забронировали, готова к выдаче. Забрать её можно ${dayRu} с ${d.from} до ${d.to}. Место выдачи: ${d.place}. Номер брони: ${d.code}. Мы будем держать книгу для вас до ${untilRu}. Если не сможете прийти, пожалуйста, отмените бронь в личном кабинете. С уважением, библиотека NIS Kitap.`,
  };
}
