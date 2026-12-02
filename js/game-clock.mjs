export const GAME_ZONE = 'Asia/Tokyo';
export const DAY_MS = 86400000;
const formats = new Map();

export function gameDay(timestamp = Date.now(), zone = GAME_ZONE) {
  if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }));
  const fields = Object.fromEntries(formats.get(zone).formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return [fields.year.padStart(4, '0'), fields.month, fields.day].join('-');
}

export const calendarDay = ms => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date, amount) => calendarDay(Date.parse(date) + amount * DAY_MS);

export function weekStart(date) {
  const weekday = new Date(date).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function validInstant(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z'));
}

export function inWindow(data, now = Date.now()) {
  return (!data.startAt || now >= Date.parse(data.startAt)) && (!data.endAt || now < Date.parse(data.endAt));
}

// Convert a calendar date at 00:00 in the configured zone. Handles zones with non-whole-hour offsets.
export function dayStart(date, zone = GAME_ZONE) {
  const target = Date.parse(date);
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  let instant = target;
  for (let i = 0; i < 3; i++) {
    const fields = Object.fromEntries(format.formatToParts(instant).map(({ type, value }) => [type, value]));
    const local = Date.parse(gameDay(instant, zone)) +
      (+fields.hour * 3600 + +fields.minute * 60 + +fields.second) * 1000;
    if (local === target) break;
    instant += target - local;
  }
  return instant;
}
