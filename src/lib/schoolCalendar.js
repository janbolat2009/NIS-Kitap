const DAY = 86_400_000;
const DEFAULT_OFFSET = '+05:00';
const LOCALES = { kz: 'kk-KZ', ru: 'ru-RU', en: 'en-GB' };

function offsetMs(offset) {
  const midnight = Date.parse(`2000-01-01T00:00:00${offset || DEFAULT_OFFSET}`);
  return Number.isFinite(midnight) ? Date.UTC(2000, 0, 1) - midnight : 5 * 3600_000;
}

export function schoolDay(value, offset) {
  if (value == null || value === '') return '';
  const date = new Date(new Date(value).getTime() + offsetMs(offset));
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
}

export function shiftDay(day, amount) {
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) ? new Date(ms + amount * DAY).toISOString().slice(0, 10) : '';
}

export function schoolDayStart(day, offset) {
  return Date.parse(`${day}T00:00:00Z`) - offsetMs(offset);
}

export function schoolDateLabel(value, offset, language, { time = false, month = false } = {}) {
  if (value == null || value === '') return '';
  const local = new Date(new Date(value).getTime() + offsetMs(offset));
  if (!Number.isFinite(local.getTime())) return '';
  return new Intl.DateTimeFormat(LOCALES[language] || LOCALES.ru, {
    timeZone: 'UTC', year: 'numeric', month: 'long', ...(!month ? { day: 'numeric' } : {}),
    ...(time ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).format(local);
}

export function parseSchoolDay(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) && shiftDay(day, 0) === day ? day : '';
}
