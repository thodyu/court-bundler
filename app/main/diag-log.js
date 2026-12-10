'use strict';

// The diagnostic log of spec T5.5 and section 4.7, in
// %LOCALAPPDATA%\CourtBundler\logs\diagnostic.log: one JSON line per call of the
// preload API, holding counts, rule IDs, timings, error codes and the demo's
// acting user's role only. Support
// works from it, so it must never hold document text, a file name or a person's
// name. A line is built only from fixed lists: the call's name from the API's
// own, a count only under a name below, a rule ID only from the profile and the
// proposer, and a code only from the engines' refusal codes, the API's own and
// Node's error numbers. Anything else becomes "other", or is counted and dropped.
// A message is never written.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const profile = require('../../engine/profiles/state-civil-efs');
const { RULES } = require('../../engine/time');
const { STATUSES } = require('../../engine/report');

const RULE_IDS = new Set([...Object.keys(profile.RULES), ...Object.keys(RULES)]);

// The engines' refusal codes, then the API's own.
const KNOWN_CODES = [
  'input', 'matter', 'initials', 'character', 'unreadable', 'too-large', 'body-numbered', 'body-corner', 'mark-clash', 'name', 'render',
  'lock-record', 'unknown-user', 'role', 'period-days', 'outside-calendar', 'no-deadline', 'extension-max', 'extension-days',
  'directed', 'extension-once', 'calendar-source', 'calendar-name', 'already-confirmed',
  'call', 'argument', 'path', 'demo-mode', 'not-built', 'error',
];
// The acting user's role, the only part of a user a line takes (ruled on build issue 22, D2).
const ROLES = ['lawyer', 'staff'];
const NODE_CODES = new Set(Object.keys(os.constants.errno));
const NODE_ERR = /^ERR_[A-Z0-9]+(_[A-Z0-9]+)*$/;

const COUNT_KEYS = ['files', 'pages', 'checks', 'warnings', 'exhibits', 'lines', 'proposals', 'rows', ...STATUSES];

const codeOf = (c) => (KNOWN_CODES.includes(c) || NODE_CODES.has(c) || (typeof c === 'string' && NODE_ERR.test(c)) ? c : 'other');

// The line for one call. calls: the API's call names.
function lineOf({ call, ms, ok, code, counts, ruleIds, role, at = new Date() }, calls) {
  const line = {
    t: at.toISOString(),
    call: calls.includes(call) || call === 'unknown' ? call : 'other',
    ms: typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? Math.round(ms * 10) / 10 : null,
    ok: ok === true,
  };
  if (code !== undefined) line.code = codeOf(code);
  if (role !== undefined) line.role = ROLES.includes(role) ? role : 'other';
  if (counts && typeof counts === 'object') {
    const kept = Object.fromEntries(COUNT_KEYS.filter((k) => Number.isSafeInteger(counts[k]) && counts[k] >= 0).map((k) => [k, counts[k]]));
    if (Object.keys(kept).length) line.counts = kept;
  }
  if (Array.isArray(ruleIds)) {
    const kept = [...new Set(ruleIds.filter((r) => RULE_IDS.has(r)))];
    if (kept.length) line.ruleIds = kept;
    const other = ruleIds.filter((r) => !RULE_IDS.has(r)).length;
    if (other) line.otherRuleIds = other;
  }
  return line;
}

// The log in dir. A line that cannot be written is dropped, so the log never
// stops a call.
function createDiagLog(dir, { calls }) {
  const file = path.join(dir, 'diagnostic.log');
  return {
    file,
    record(entry) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(file, `${JSON.stringify(lineOf(entry, calls))}\n`);
      } catch {
        // the log is for support only
      }
    },
  };
}

function defaultLogsDir(env = process.env) {
  return path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'CourtBundler', 'logs');
}

module.exports = { createDiagLog, lineOf, defaultLogsDir, KNOWN_CODES, RULE_IDS, COUNT_KEYS };
