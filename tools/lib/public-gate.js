'use strict';

// The logic of tools/public-gate: the pin read from ci.yml, the gitleaks run, and the search of a tree.
// A finding is { path, line, kind }, with line 0 for a whole file. A finding holds no text that
// matched, and a path is printed through `mask`, so a finding line holds no passed-in name.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { constants: { MAX_STRING_LENGTH } } = require('node:buffer');
const { spawnSync } = require('node:child_process');
const { sha256 } = require('./electron');
const { isOutside } = require('./smoke');

const ALLOW_FILE = 'tools/public-gate-allow.txt';
const MASK = '***';

// A file is a PDF, Word, Excel, PowerPoint, image, zip, gzip or 7z file by its extension, or by its
// first bytes, so a renamed file is still found. A .docx, .xlsx or .pptx is a zip, so the zip
// signature finds it under any name.
const BINARY_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.tif', '.tiff',
  '.zip', '.gz', '.7z',
];
// A PDF reader looks for %PDF- in the first 1024 bytes of a file, so a PDF may have bytes before its
// header, and the PDF header is not one of the signatures below, which hold only at the start of a
// file. engine/bundle/documents.js (kindOf) makes the same test. It is not required here, since it
// loads the bundle engine and pdf-lib, which this tool otherwise needs none of.
const PDF_HEADER = Buffer.from('%PDF-');
const PDF_HEADER_WINDOW = 1024;
const SIGNATURES = [
  Buffer.from([0x50, 0x4b, 0x03, 0x04]), // zip
  Buffer.from([0x50, 0x4b, 0x05, 0x06]), // zip with no entry
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), // OLE, the old Word, Excel and PowerPoint format
  Buffer.from([0x1f, 0x8b]), // gzip
  Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]), // 7z
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), // PNG
  Buffer.from([0xff, 0xd8, 0xff]), // JPEG
  Buffer.from('GIF87a'),
  Buffer.from('GIF89a'),
];

// A file longer than a string can be is not read. It is one finding of its own, since the gate cannot
// say it searched it.
const MAX_FILE_BYTES = MAX_STRING_LENGTH;

// An address is a finding unless its domain is example.invalid or ends in .example.invalid. An
// unquoted local part must start at the start of a run of address characters, so the search reads
// each run of a long line once, and it may hold any letter or digit. A quoted local part is the text
// between two quotes on one line. A label of the domain may hold any letter or digit, and the last
// label starts with two letters, so a version after an @ is no address.
const EMAIL = /(?:(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+|"[^"\r\n]+")@((?:[\p{L}\p{N}-]+\.)+\p{L}{2}[\p{L}\p{N}-]*)/gu;
const ALLOWED_DOMAIN = 'example.invalid';

// The name of a double-density image (a name, an @, a digit run and x, then an image extension) reads
// as an address, and is none. It is left out only when the whole domain has that form, so an address
// at 2x.com or at 2x.png.firm.test is still found.
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'tif', 'tiff'];
const IMAGE_DENSITY_DOMAIN = new RegExp(`^\\d+x\\.(?:${IMAGE_EXTENSIONS.join('|')})$`);

// A drive letter, then Users, then a user folder, with either slash and a doubled one (JSON, source).
// The drive is a letter and a colon, or a letter and a dollar sign, the admin share of a drive
// (\\host\c$\Users\<user>). The user is captured so the accounts below can be left out.
const WINDOWS_USER_PATH = /(?<![A-Za-z0-9])[A-Za-z](?::|\$)[\\/]+Users[\\/]+([^\\/\s"'<>|*?:]+)/gi;

// The accounts of GitHub's hosted runners. A path under one of them holds no private name.
const GITHUB_RUNNER_USERS = ['runner', 'runneradmin'];

class UsageError extends Error {
  constructor(message, { showUsage = true } = {}) {
    super(message);
    this.showUsage = showUsage;
  }
}

class GateError extends Error {}

function readFileFor(file, what, mask) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    throw new UsageError(`cannot read ${what} ${mask(file)} (${error.code || 'unreadable'})`);
  }
}

// The pin is the one GITLEAKS_SHA256 line of ci.yml, so CI and the gate share one pin.
function readPin(ciText, ciPath, mask) {
  const found = [...ciText.matchAll(/^[ \t]*GITLEAKS_SHA256:[ \t]*["']?([^"'\s#]*)["']?[ \t]*(?:#.*)?$/gm)];
  if (found.length === 0) throw new UsageError(`${mask(ciPath)} has no GITLEAKS_SHA256 line`, { showUsage: false });
  if (found.length > 1) throw new UsageError(`${mask(ciPath)} has more than one GITLEAKS_SHA256 line`, { showUsage: false });
  const pin = found[0][1].toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(pin)) {
    throw new UsageError(`GITLEAKS_SHA256 in ${mask(ciPath)} is not 64 hexadecimal digits`, { showUsage: false });
  }
  return pin;
}

// Reads the saved tarball once and checks it against the pin before anything is unpacked or run. It
// returns the bytes that were hashed, so the bytes that are unpacked are those.
function checkTarball({ tarball, ciPath, mask }) {
  const pin = readPin(readFileFor(ciPath, 'the ci file', mask).toString('utf8'), ciPath, mask);
  const bytes = readFileFor(tarball, 'the gitleaks file', mask);
  const actual = sha256(bytes);
  if (actual !== pin) {
    throw new UsageError(`${mask(tarball)} has sha256 ${actual}, but GITLEAKS_SHA256 in ${mask(ciPath)} is ${pin}`, { showUsage: false });
  }
  return { file: tarball, bytes };
}

// The first line of a process's stderr, masked and then cut to 200 characters, so that the cut leaves
// no part of a name. A stderr with nothing in it gives words that say so, not an empty cause.
function stderrLine(text, mask) {
  const line = mask((text || '').trim().split('\n')[0]).slice(0, 200);
  return line === '' ? 'stderr was empty' : line;
}

// How a process ended, for a message: a signal names the signal, since it has no status.
const endOf = (run) => (run.signal ? `was stopped by signal ${run.signal}` : `failed with status ${run.status}`);

// The lines of a text, whatever its line ends.
const splitLines = (text) => text.split(/\r\n|\n|\r/);

function parseReport(text, treeAbs) {
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    throw new GateError('the gitleaks report is not valid JSON');
  }
  const entryOk = (entry) =>
    entry && typeof entry === 'object' && typeof entry.File === 'string' && Number.isInteger(entry.StartLine) && entry.StartLine >= 1;
  if (!Array.isArray(report) || !report.every(entryOk)) {
    throw new GateError('the gitleaks report is not a list of findings');
  }
  return report.map((entry) => {
    // gitleaks names a file by the folder it was given, so the finding is cut back to a tree path.
    // isOutside is true for the folder above the tree and for a path that leaves it, and false for a name
    // that merely starts with two dots (..env.local).
    const file = path.resolve(treeAbs, entry.File);
    if (file === treeAbs || isOutside(treeAbs, file)) {
      throw new GateError('the gitleaks report names a file outside the tree');
    }
    return { path: path.relative(treeAbs, file).split(path.sep).join('/'), line: entry.StartLine, kind: 'gitleaks' };
  });
}

// The gate sets gitleaks' configuration itself, so nothing in the tree, in the caller's folder or in
// the caller's environment can switch a rule off: its own config file extends the default rules, its
// ignore path is an empty folder, the allow comments are ignored, and the two variables that name a
// config are removed from gitleaks' environment.
const GITLEAKS_CONFIG_TEXT = '[extend]\nuseDefault = true\n';

// gitleaks 8.30.1 reads the .gitleaksignore at the root of the tree it scans whatever its ignore path
// is (a probe of the release showed it), so the flags above cannot stop that one file. Its presence is
// a finding of its own, so a file in the tree cannot silence gitleaks and leave the gate clean.
const GITLEAKS_IGNORE_FILE = '.gitleaksignore';

function gitleaksEnvironment() {
  const env = { ...process.env };
  delete env.GITLEAKS_CONFIG;
  delete env.GITLEAKS_CONFIG_TOML;
  return env;
}

// Unpacks the checked tarball into a new temporary folder, runs `gitleaks dir` on the tree and removes
// the folder. gitleaks exits 0 whatever it finds (--exit-code 0), so any other status is a failure of
// gitleaks itself, and no failure is read as a clean tree.
function runGitleaks({ saved, tree, mask }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'public-gate-'));
  try {
    // tar reads the bytes the gate hashed from its standard input, and takes the one member.
    const unpack = spawnSync('tar', ['-xzf', '-', '-C', work, 'gitleaks'], { input: saved.bytes, encoding: 'utf8' });
    if (unpack.error || unpack.status !== 0) {
      const cause = unpack.error ? unpack.error.message : unpack.signal ? `tar ${endOf(unpack)}` : stderrLine(unpack.stderr, mask);
      throw new GateError(`cannot unpack ${mask(saved.file)}: ${cause}`);
    }
    const reportFile = path.join(work, 'report.json');
    const configFile = path.join(work, 'gitleaks.toml');
    const ignoreFolder = path.join(work, 'ignore');
    fs.writeFileSync(configFile, GITLEAKS_CONFIG_TEXT);
    fs.mkdirSync(ignoreFolder);
    const run = spawnSync(
      path.join(work, 'gitleaks'),
      [
        'dir', tree,
        '--config', configFile,
        '--gitleaks-ignore-path', ignoreFolder,
        '--ignore-gitleaks-allow',
        '--no-banner', '--redact', '--exit-code', '0', '--report-format', 'json', '--report-path', reportFile,
      ],
      { encoding: 'utf8', maxBuffer: 1 << 28, env: gitleaksEnvironment() },
    );
    if (run.error) throw new GateError(`cannot run gitleaks: ${mask(run.error.message)}`);
    if (run.status !== 0) throw new GateError(`gitleaks ${endOf(run)}${run.signal ? '' : `: ${stderrLine(run.stderr, mask)}`}`);
    if (!fs.existsSync(reportFile)) throw new GateError('the gitleaks report was not written');
    return parseReport(fs.readFileSync(reportFile, 'utf8'), tree);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// The bar is written as \x7c, so a broken copy can take it out of the list on its own.
const escapeRegExp = (text) => text.replace(/[\\^$.*+?()[\]{}\x7c/]/g, '\\$&');

// A name matches without regard to case, where the characters on each side are not letters, so an
// underscore, a digit or punctuation ends it (ann_notes and ann2 are found, annex is not). A blank
// in a name matches a run of blanks. The longest name comes first, so a name that holds another
// is masked whole.
function wordPattern(words, flags) {
  if (words.length === 0) return null;
  const alternatives = words
    .map((word) => word.trim())
    .sort((a, b) => b.length - a.length)
    .map((word) => word.split(/\s+/).map(escapeRegExp).join('[ \\t]+'));
  return new RegExp(`(?<!\\p{L})(?:${alternatives.join('|')})(?!\\p{L})`, flags);
}

const ESCAPE_RUN = /(?:%[0-9a-fA-F]{2})+/g;

// A run of %XX escapes decoded as UTF-8, or null when the run is not UTF-8.
function decodeRun(run) {
  try {
    return decodeURIComponent(run);
  } catch {
    return null; // not UTF-8
  }
}

// The text with each run of %XX escapes decoded as UTF-8. A run that is not UTF-8 stays as it is.
function decodePercent(text) {
  if (!text.includes('%')) return text;
  return text.replace(ESCAPE_RUN, (run) => decodeRun(run) ?? run);
}

// The same decoding, with for each UTF-16 unit of the result the span [from, to) of the text it came
// from, so a match in the decoded text can be found in the text as it stands. A character that was
// written as escapes has the span of its escapes, three characters for each byte of the character.
function decodePercentMapped(text) {
  let decoded = '';
  const from = [];
  const to = [];
  const keep = (start, end) => {
    for (let i = start; i < end; i++) {
      decoded += text[i];
      from.push(i);
      to.push(i + 1);
    }
  };
  let last = 0;
  for (const found of text.matchAll(ESCAPE_RUN)) {
    keep(last, found.index);
    last = found.index + found[0].length;
    const run = decodeRun(found[0]);
    if (run === null) {
      keep(found.index, last);
      continue;
    }
    let at = found.index;
    for (const character of run) {
      const end = at + 3 * Buffer.byteLength(character);
      decoded += character;
      for (let unit = 0; unit < character.length; unit++) {
        from.push(at);
        to.push(end);
      }
      at = end;
    }
  }
  keep(last, text.length);
  return { decoded, from, to };
}

// Prints each part of a path that matches a passed-in name or machine name as ***. The path is
// matched as it stands and with its %XX escapes decoded, as the search of a path matches it, so a
// name written with escapes is masked over its whole escaped span, and the parts that overlap are one.
function makeMask(names, machines) {
  const pattern = wordPattern([...names, ...machines], 'giu');
  if (!pattern) return (text) => text;
  return (text) => {
    const spans = [...text.matchAll(pattern)].map((found) => [found.index, found.index + found[0].length]);
    if (text.includes('%')) {
      const { decoded, from, to } = decodePercentMapped(text);
      for (const found of decoded.matchAll(pattern)) spans.push([from[found.index], to[found.index + found[0].length - 1]]);
    }
    const merged = [];
    for (const [start, stop] of spans.sort((a, b) => a[0] - b[0])) {
      const previous = merged[merged.length - 1];
      if (previous && start < previous[1]) previous[1] = Math.max(previous[1], stop);
      else merged.push([start, stop]);
    }
    let masked = '';
    let at = 0;
    for (const [start, stop] of merged) {
      masked += text.slice(at, start) + MASK;
      at = stop;
    }
    return masked + text.slice(at);
  };
}

// Reads the allow-list of the tree: one exact path a line, with # comment lines and blank lines.
// It is read through the path's real location, and only when that stays inside the tree, so a link
// out of the tree cannot supply it. A line that names no file of the tree is a problem, since it
// shows an allowance that no longer holds.
function readAllowList(tree, treeFiles, mask) {
  const noAllowList = { allowed: new Set(), problems: [] };
  let real;
  try {
    real = fs.realpathSync(path.join(tree, ALLOW_FILE));
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return noAllowList;
    throw error;
  }
  if (isOutside(fs.realpathSync(tree), real)) {
    return { allowed: new Set(), problems: [`${ALLOW_FILE} is a link that leaves the tree, so it is not read`] };
  }
  const allowed = new Set();
  const problems = [];
  splitLines(fs.readFileSync(real, 'utf8')).forEach((raw, index) => {
    const entry = raw.trim();
    if (entry === '' || entry.startsWith('#')) return;
    if (treeFiles.has(entry)) allowed.add(entry);
    else problems.push(`${ALLOW_FILE} line ${index + 1} names no file of the tree: ${mask(entry)}`);
  });
  return { allowed, problems };
}

function isBinaryFile(name, bytes) {
  const lower = name.toLowerCase();
  return BINARY_EXTENSIONS.some((extension) => lower.endsWith(extension)) ||
    bytes.subarray(0, PDF_HEADER_WINDOW).includes(PDF_HEADER) ||
    SIGNATURES.some((signature) => bytes.subarray(0, signature.length).equals(signature));
}

// Reads four bytes at a time as one code point. A value that is no character (above U+10FFFF, or a
// surrogate) is U+FFFD, and one to three bytes left over at the end are dropped.
function decodeUtf32(bytes, bigEndian) {
  const count = Math.floor(bytes.length / 4);
  const pieces = [];
  for (let first = 0; first < count; first += 4096) {
    const codePoints = [];
    for (let i = first; i < Math.min(count, first + 4096); i++) {
      const value = bigEndian ? bytes.readUInt32BE(i * 4) : bytes.readUInt32LE(i * 4);
      codePoints.push(value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff) ? 0xfffd : value);
    }
    pieces.push(String.fromCodePoint(...codePoints));
  }
  return pieces.join('');
}

// The text of a file. A file that starts with a UTF-32 or UTF-16 byte order mark is read as that, in
// either byte order, and any other file as UTF-8. FF FE 00 00 is the UTF-32 little-endian mark, which
// is tried before the UTF-16 one it starts with. A last odd byte of a UTF-16 file is dropped (toString
// drops it for little-endian, and swap16 refuses an odd length, so big-endian is cut to an even one first).
function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0 && bytes[3] === 0) return decodeUtf32(bytes.subarray(4), false);
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff) return decodeUtf32(bytes.subarray(4), true);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return Buffer.from(bytes.subarray(2, bytes.length - (bytes.length % 2))).swap16().toString('utf16le');
  }
  return bytes.toString('utf8');
}

function hasOtherEmail(text) {
  if (!text.includes('@')) return false;
  for (const match of text.matchAll(EMAIL)) {
    const domain = match[1].toLowerCase();
    if (IMAGE_DENSITY_DOMAIN.test(domain)) continue;
    if (domain !== ALLOWED_DOMAIN && !domain.endsWith(`.${ALLOWED_DOMAIN}`)) return true;
  }
  return false;
}

function hasUserPath(text) {
  for (const match of text.matchAll(WINDOWS_USER_PATH)) {
    if (!GITHUB_RUNNER_USERS.includes(match[1].toLowerCase())) return true;
  }
  return false;
}

// The kinds a piece of text holds, read as it stands and with its %XX escapes decoded. The name of a
// file is read for names only, since the name of a double-density image holds an @ and a dot after it
// and is no address.
function textKinds(text, { namePattern, machinePattern }, { onlyNames }) {
  const kinds = new Set();
  const decoded = decodePercent(text);
  for (const variant of decoded === text ? [text] : [text, decoded]) {
    if (!onlyNames && hasOtherEmail(variant)) kinds.add('email');
    if (!onlyNames && hasUserPath(variant)) kinds.add('windows-user-path');
    if (machinePattern && machinePattern.test(variant)) kinds.add('machine-name');
    if (namePattern && namePattern.test(variant)) kinds.add('personal-name');
  }
  return kinds;
}

// Lists every regular file of the tree, and every link, which git stores as the text of its target.
// A link is never followed. Anything else (a socket, a named pipe) cannot be in a git tree, and is
// skipped and named in `skipped`.
function listFiles(tree, relative, files, skipped) {
  for (const entry of fs.readdirSync(path.join(tree, relative), { withFileTypes: true })) {
    const name = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) listFiles(tree, name, files, skipped);
    else if (entry.isFile()) files.push({ name, link: false });
    else if (entry.isSymbolicLink()) files.push({ name, link: true });
    else skipped.push(name);
  }
}

// Searches the path of each file of the tree for a name and a machine name, and reads each file line
// by line, and the target of each link as one line. A binary file by name or by its first bytes is
// one whole-file finding unless the tree's own allow-list names its path, and is still read as text.
// A .gitleaksignore at the root of the tree is one whole-file gitleaks finding. A file too long to read
// is one whole-file finding and is not read. `problems` holds the lines for
// stderr: an allow-list that is not read, and an allow-list line that names no file.
function scanTree(tree, { names = [], machines = [], mask }) {
  const patterns = { namePattern: wordPattern(names, 'iu'), machinePattern: wordPattern(machines, 'iu') };
  const files = [];
  const skipped = [];
  listFiles(tree, '', files, skipped);
  const { allowed, problems } = readAllowList(tree, new Set(files.map((file) => file.name)), mask);
  const findings = [];
  for (const { name: file, link } of files) {
    for (const kind of textKinds(file, patterns, { onlyNames: true })) findings.push({ path: file, line: 0, kind });
    if (file === GITLEAKS_IGNORE_FILE) findings.push({ path: file, line: 0, kind: 'gitleaks' });
    const absolute = path.join(tree, file);
    if (!link && fs.statSync(absolute).size > MAX_FILE_BYTES) {
      findings.push({ path: file, line: 0, kind: 'too-large' });
      continue;
    }
    const bytes = link ? Buffer.from(fs.readlinkSync(absolute)) : fs.readFileSync(absolute);
    if (isBinaryFile(file, bytes) && !allowed.has(file)) findings.push({ path: file, line: 0, kind: 'binary-file' });
    splitLines(decodeText(bytes)).forEach((line, index) => {
      for (const kind of textKinds(line, patterns, { onlyNames: false })) findings.push({ path: file, line: index + 1, kind });
    });
  }
  return { findings, skipped, problems };
}

// One line per finding, in path, line and kind order, with no repeat, each path through `mask`.
function formatFindings(findings, mask) {
  const text = (f) => (f.line === 0 ? `${mask(f.path)}: ${f.kind}` : `${mask(f.path)}:${f.line}: ${f.kind}`);
  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const sorted = [...findings].sort((a, b) => compare(a.path, b.path) || a.line - b.line || compare(a.kind, b.kind));
  const seen = new Set();
  return sorted
    .filter((f) => {
      const key = `${f.path}\0${f.line}\0${f.kind}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(text);
}

module.exports = { UsageError, GateError, checkTarball, runGitleaks, scanTree, formatFindings, readPin, makeMask };
