'use strict';

// Calendar dates and times for the deadline proposer (spec F4). A date is an ISO
// string, YYYY-MM-DD, and a time is 24-hour HH:MM, both in Singapore time.
// Arithmetic runs on UTC day numbers, so the machine's own zone never enters a
// computation. Singapore keeps UTC+8 all year, with no summer time.

const { Refusal } = require('./refusal');

const DAY_MS = 86400000;
const SINGAPORE_MS = 8 * 3600000;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isoOf = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

// The UTC day number of a date, or null for anything that is not a real date.
function dayNumber(iso) {
  const m = typeof iso === 'string' && ISO.exec(iso);
  if (!m) return null;
  const n = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS;
  return isoOf(n) === iso ? n : null;
}

const isDate = (iso) => dayNumber(iso) !== null;

function checkDate(iso, what = 'date') {
  if (!isDate(iso)) throw new Refusal('input', `The ${what} ${JSON.stringify(iso)} is not a date of the form YYYY-MM-DD.`);
  return iso;
}

// Minutes after midnight of a 24-hour time.
function minutes(time) {
  const m = typeof time === 'string' && TIME.exec(time);
  if (!m) throw new Refusal('input', `The time ${JSON.stringify(time)} is not a 24-hour time of the form HH:MM.`);
  return Number(m[1]) * 60 + Number(m[2]);
}

const addDays = (iso, n) => isoOf(dayNumber(iso) + n);
const weekdayIndex = (iso) => new Date(dayNumber(iso) * DAY_MS).getUTCDay();
const weekdayName = (iso) => WEEKDAYS[weekdayIndex(checkDate(iso))];
const isWeekend = (iso) => [0, 6].includes(weekdayIndex(iso));

// 1 Jan 2028, as the spec writes a date in its messages.
function shortDate(iso) {
  const [y, mo, d] = checkDate(iso).split('-').map(Number);
  return `${d} ${MONTHS[mo - 1]} ${y}`;
}

// Mon 16 Nov 2026, as the spec writes a date with its weekday.
const display = (iso) => `${weekdayName(iso).slice(0, 3)} ${shortDate(iso)}`;

// The date and time in Singapore of an instant, to the minute. Seconds are
// dropped, so 17:00:30 reads as 17:00, which the 5 pm rule flags.
function singaporeTime(instant) {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) throw new Refusal('input', 'Singapore time needs an instant, as a valid Date.');
  const text = new Date(instant.getTime() + SINGAPORE_MS).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
}

module.exports = { dayNumber, isDate, checkDate, minutes, addDays, weekdayName, isWeekend, shortDate, display, singaporeTime };
