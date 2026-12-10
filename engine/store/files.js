'use strict';

// Writing and reading event files (spec section 4.6, T0.8). An event is written
// to a temporary name in the same folder and renamed, so no reader ever sees an
// event's final name before its content is complete. The store never edits or
// deletes an event file. It calls fs through the module object so a test can
// stand in for one call.

const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { TEMP, eventFileName, parseEventFileName, checkPcName, isTemp, byName } = require('./names');
const events = require('./events');

// Windows can refuse a rename for a moment while another program (a virus scan,
// a file share) holds the file. Each try waits a little longer.
const RETRIES = [10, 20, 40, 80, 160];
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

// `again(error)` may allow a try for an error outside BUSY.
async function retried(op, again = async () => false) {
  for (let i = 0; ; i += 1) {
    try {
      return await op();
    } catch (error) {
      if (i >= RETRIES.length || !(BUSY.has(error.code) || (await again(error)))) throw error;
      await new Promise((r) => setTimeout(r, RETRIES[i]));
    }
  }
}

const exists = (file) =>
  fsp.access(file).then(
    () => true,
    () => false,
  );

// Writes text to a temporary file beside `file`, flushes it, and renames it.
// Unless `replace` is set, it first checks that no file is at `file` and gives up
// if one is. The check and the rename are two steps, and a rename replaces a
// file, so two writers could still meet in between. For an event that needs the
// same PC, the same millisecond and the same 8 hex random part. The temporary
// name has its own random part, so a file left by a writer that was killed never
// stands in the way of a later write.
async function writeAtomic(file, text, { replace = false } = {}) {
  const temp = `${file}.${crypto.randomBytes(4).toString('hex')}${TEMP}`;
  const handle = await fsp.open(temp, 'wx');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } catch (error) {
    await handle.close();
    await fsp.unlink(temp).catch(() => {});
    throw error;
  }
  await handle.close();
  if (!replace && (await exists(file))) {
    await retried(() => fsp.unlink(temp));
    return false;
  }
  // A file share can answer ENOENT for a rename that raced its own record of the
  // folder. While the temporary file is still there, that is tried once more.
  let lost = false;
  const raced = async (error) => error.code === 'ENOENT' && !lost && (lost = true) && exists(temp);
  try {
    await retried(() => fsp.rename(temp, file), raced);
  } catch (error) {
    await fsp.unlink(temp).catch(() => {});
    throw error;
  }
  return true;
}

// The last time each writer (a folder and a PC name) used in this process. A new
// event takes a time after it, so one writer never gives two events the same
// millisecond, and its events sort in the order it wrote them, even when the
// clock has not moved on or has gone back.
const lastTime = new Map();

function writerTime(dir, pc, now) {
  const key = `${path.resolve(dir)}\n${pc}`;
  const time = Math.max(now, (lastTime.get(key) ?? -Infinity) + 1);
  lastTime.set(key, time);
  return time;
}

// Writes one event into `dir` and resolves with its file name.
async function writeEvent(dir, event, { pc, user, now = Date.now() }) {
  const body = { type: event.type, ...event, user };
  if (!events.known(body.type)) throw new Error(`The store does not know the event type ${JSON.stringify(body.type)}.`);
  const problem = events.problem(body);
  if (problem) throw new Error(`The ${body.type} event is not complete: ${problem}.`);
  checkPcName(pc);
  const text = `${JSON.stringify(body, null, 2)}\n`;
  const time = writerTime(dir, pc, new Date(now).getTime());
  await fsp.mkdir(dir, { recursive: true });
  for (;;) {
    const name = eventFileName({ pc, now: time });
    if (await writeAtomic(path.join(dir, name), text)) return name;
  }
}

// Every name in the folder, in name order. A folder that is not there is empty.
async function listFolder(dir) {
  try {
    return (await fsp.readdir(dir)).sort(byName);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

const SKIP = {
  temporary: 'a temporary file, from a write in progress or a writer that stopped',
  name: 'not an event file name',
  'not-event': 'not an event: no type',
};

// Reads every event in the folder in name order. A file that cannot be folded is
// skipped and reported with its name, a code and a reason. `names` is the
// folder's listing when the caller has it already.
async function readEvents(dir, names) {
  const out = { events: [], skipped: [] };
  const skip = (file, code, reason = SKIP[code]) => out.skipped.push({ file, code, reason });
  for (const file of names || (await listFolder(dir))) {
    if (isTemp(file)) {
      skip(file, 'temporary');
      continue;
    }
    const named = parseEventFileName(file);
    if (!named) {
      skip(file, 'name');
      continue;
    }
    let text;
    try {
      text = await fsp.readFile(path.join(dir, file), 'utf8');
    } catch (error) {
      skip(file, 'read', `cannot be read: ${error.code || error.message}`);
      continue;
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch (error) {
      skip(file, 'parse', `does not parse: ${error.message}`);
      continue;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.type !== 'string') {
      skip(file, 'not-event');
      continue;
    }
    const problem = events.known(body.type) && events.problem(body);
    if (problem) {
      skip(file, 'invalid', `a ${body.type} event that is not complete: ${problem}`);
      continue;
    }
    out.events.push({ file, pc: named.pc, at: named.at, body });
  }
  return out;
}

module.exports = { writeAtomic, writeEvent, listFolder, readEvents };
