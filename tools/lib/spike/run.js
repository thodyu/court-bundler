'use strict';

// Runs spike steps in child processes while watching the PC's free memory. Other
// agents share the build machine, so a step starts only with about 2 GB free and
// is stopped if free memory falls under 1.5 GB. A step may also be given a time
// limit, past which it is stopped in the same way. A child that runs several
// steps may have that limit for each of them.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { GB, STOP_FREE, LowMemoryError, checkFreeToStart } = require('../../../fixtures/lib/memory');

// How often a watched child's free memory and time are checked.
const POLL_MS = 100;

// Runs a command, watching free memory every POLL_MS, and returns its stdout. The
// child is killed if free memory falls under STOP_FREE, or if it runs past timeMs.
// With stepMark, timeMs is for each step: the clock starts again at each line of
// stdout that begins with stepMark, the rest of the line naming the step. A child
// that prints no mark has timeMs for the whole run.
function watched(command, args, { label, env, timeMs = Infinity, stepMark } = {}) {
  checkFreeToStart(label);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: env || process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let lowest = os.freemem();
    let stopped;
    let started = Date.now();
    let step = '';
    let partLine = '';
    child.stdout.on('data', (d) => {
      stdout += d;
      if (!stepMark) return;
      const lines = (partLine + d).split(/\r?\n/);
      partLine = lines.pop();
      for (const line of lines) {
        if (!line.startsWith(stepMark)) continue;
        started = Date.now();
        step = line.slice(stepMark.length);
      }
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    const timer = setInterval(() => {
      const free = os.freemem();
      lowest = Math.min(lowest, free);
      if (stopped) return;
      if (free < STOP_FREE) {
        stopped = new LowMemoryError(`${(free / GB).toFixed(2)} GB free, under the 1.5 GB floor, so ${label} was stopped`);
        child.kill();
      } else if (Date.now() - started > timeMs) {
        stopped = new Error(`${label} ran past its limit of ${(timeMs / 1000).toFixed(1)} s${step ? ` in ${step}` : ''} and was stopped`);
        child.kill();
      }
    }, POLL_MS);
    child.on('error', (error) => {
      clearInterval(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearInterval(timer);
      if (stopped) reject(stopped);
      else resolve({ code, stdout, stderr, lowestFreeBytes: lowest });
    });
  });
}

// The last SPIKE-RESULT line of a child's output, parsed.
function resultOf(run, label) {
  const line = run.stdout
    .split(/\r?\n/)
    .reverse()
    .find((l) => l.startsWith('SPIKE-RESULT '));
  if (!line) throw new Error(`${label} printed no result (exit ${run.code})\n${run.stderr.slice(-2000)}`);
  const result = JSON.parse(line.slice('SPIKE-RESULT '.length));
  if (result.error) throw new Error(`${label} failed: ${result.error}`);
  return { ...result, lowestFreeBytes: run.lowestFreeBytes };
}

async function nodeStep(step, fixtures, keep, file) {
  const run = await watched(process.execPath, [path.join(__dirname, 'child.js'), step, fixtures, keep, file || ''], { label: step });
  return resultOf(run, step);
}

// Generates fixtures with the generator's own command line, watched like a step.
// A generator stopped by the guard cannot clean up, so its half-made fixture
// folders (<name>.partial-*) are removed here.
async function generateWatched(out, names) {
  const removePartials = () => {
    if (!fs.existsSync(out)) return;
    for (const entry of fs.readdirSync(out)) if (/\.partial-/.test(entry)) fs.rmSync(path.join(out, entry), { recursive: true, force: true });
  };
  let run;
  try {
    run = await watched(process.execPath, [path.join(__dirname, '..', '..', '..', 'fixtures', 'generate'), '--out', out, ...names], {
      label: `generating ${names.join(', ')}`,
    });
  } catch (error) {
    removePartials();
    throw error;
  }
  if (run.code !== 0) {
    removePartials();
    throw new Error(`generating ${names.join(', ')} failed: ${run.stderr.trim()}`);
  }
}

module.exports = { GB, POLL_MS, watched, nodeStep, generateWatched };
