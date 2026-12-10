'use strict';

// Event file names (spec section 4.6): <UTC time>_<PC name>_<random 8 hex>.json,
// with the time written as YYYYMMDDTHHMMSSmmmZ so names sort by time. A file is
// written first under its final name plus TEMP, then renamed.

const crypto = require('node:crypto');

const TEMP = '.tmp';
const NAME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z_(.+)_([0-9a-f]{8})\.json$/;
// Letters, digits, dot, dash and underscore, as a Windows computer name allows,
// and never a name made of dots alone.
const PC_NAME = /^(?!\.+$)[A-Za-z0-9._-]+$/;

// A host name is at most 63 characters. A longer name would also make a path too
// long for Windows.
const PC_NAME_MAX = 63;

function checkPcName(pc) {
  if (typeof pc !== 'string' || !PC_NAME.test(pc)) {
    throw new Error(`The PC name ${JSON.stringify(pc)} cannot go in an event file name.`);
  }
  if (pc.length > PC_NAME_MAX) {
    throw new Error(`The PC name ${JSON.stringify(pc.slice(0, 20))}... is ${pc.length} characters, over the ${PC_NAME_MAX} an event file name takes.`);
  }
  return pc;
}

// A computer name as an event file name takes it: each character outside
// letters, digits, dot, dash and underscore becomes a dash. Windows allows
// more in a computer name, such as ~ ! ( ), and the name is in the file only for
// order and to show which PC wrote the event.
const filePcName = (hostname) => hostname.replace(/[^A-Za-z0-9._-]/g, '-');

function stamp(now) {
  return new Date(now).toISOString().replace(/[-:.]/g, '');
}

function eventFileName({ pc, now = Date.now(), random = crypto.randomBytes(4).toString('hex') }) {
  return `${stamp(now)}_${checkPcName(pc)}_${random}.json`;
}

// The PC name and the time as an ISO string, or null for a name that is not an
// event file name.
function parseEventFileName(name) {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, ms, pc] = m;
  return { pc, at: `${y}-${mo}-${d}T${h}:${mi}:${s}.${ms}Z` };
}

const isTemp = (name) => name.endsWith(TEMP);

// Names sort by UTF-16 code unit, the same on every PC whatever its locale.
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

module.exports = { TEMP, eventFileName, parseEventFileName, checkPcName, filePcName, isTemp, byName };
