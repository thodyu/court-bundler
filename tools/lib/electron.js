'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { extract } = require('./zip');
const { ICON } = require('../../app/main/icon');
const { ExeIconError, writeExeIcon } = require('./exe-icon');

const DEFAULT_VERSION = '44.5.1';
// The command that writes the pin, which a refusal of a stale pin names (build issue 233, ruling 4).
const PIN_COMMAND = 'node tools/check-electron <download folder> --dest <new folder>';

class ElectronCheckError extends Error {}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// SHASUMS256.txt lines read "<hex>  <name>", or "<hex> *<name>" with the binary
// marker. CRLF endings and upper-case hex are accepted. Returns a Map from file
// name to the list of lower-case hashes found for it. Lines of any other shape
// are ignored.
function parseShasums(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64}) [ *]?(\S.*?)\s*$/.exec(line);
    if (!match) continue;
    const name = match[2];
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(match[1].toLowerCase());
  }
  return map;
}

// The day as YYYY-MM-DD on this PC's own clock, since a check done early in the
// morning in Singapore is still the day before in UTC.
function localDay(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Checks the zip in folder against its line in SHASUMS256.txt. On a match it
// unpacks the zip into dest (which must be new or empty) and writes the pin file.
// Nothing is written on any failure. Returns the pin.
//
// The pin holds two hashes of an exe (build issue 233, ruling 1). electronExeSha256 is the hash of the
// zip's electron.exe, as Electron published it. courtBundlerExeSha256 is the hash of Court Bundler.exe
// as the portable build makes it, which is that electron.exe with the icon file written into it
// (exe-icon.js, which takes six frames of the file and no other, by ruling 9), and iconSha256 is the
// hash of the whole icon file it was made with. icon is the icon file's bytes, by default this
// repository's. The unpacked electron.exe is left as Electron made it.
// With a null icon the pin holds neither of the last two, which the portable build asks for, since
// it makes the exe itself and checks it against the committed pin.
function checkElectron({ folder, version = DEFAULT_VERSION, dest, pinPath, verifiedOn = localDay(), icon = fs.readFileSync(ICON) }) {
  const zipName = `electron-v${version}-win32-x64.zip`;
  const zipPath = path.join(folder, zipName);
  const sumsPath = path.join(folder, 'SHASUMS256.txt');
  for (const file of [zipPath, sumsPath]) {
    if (!fs.existsSync(file)) throw new ElectronCheckError(`missing ${path.basename(file)} in ${folder}`);
  }
  if (fs.existsSync(dest) && fs.readdirSync(dest).length > 0) {
    throw new ElectronCheckError(`destination is not empty: ${dest}`);
  }

  const hashes = parseShasums(fs.readFileSync(sumsPath, 'utf8')).get(zipName);
  if (!hashes) throw new ElectronCheckError(`SHASUMS256.txt has no line for ${zipName}`);
  if (new Set(hashes).size > 1) throw new ElectronCheckError(`SHASUMS256.txt has conflicting lines for ${zipName}`);
  const expected = hashes[0];

  const zip = fs.readFileSync(zipPath);
  const actual = sha256(zip);
  if (actual !== expected) {
    throw new ElectronCheckError(`${zipName} does not match SHASUMS256.txt: expected ${expected}, got ${actual}`);
  }

  // Unpack beside the destination and rename on success, so a failure leaves nothing behind.
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const staging = fs.mkdtempSync(`${dest}.partial-`);
  let pinTmp;
  let placed = false;
  try {
    extract(zip, staging);
    const exe = path.join(staging, 'electron.exe');
    if (!fs.existsSync(exe)) throw new ElectronCheckError(`${zipName} holds no electron.exe`);
    const electronExe = fs.readFileSync(exe);
    const pin = { version, zipName, zipSha256: expected, electronExeSha256: sha256(electronExe) };
    if (icon) {
      pin.iconSha256 = sha256(icon);
      try {
        pin.courtBundlerExeSha256 = sha256(writeExeIcon(electronExe, icon));
      } catch (error) {
        if (!(error instanceof ExeIconError)) throw error;
        throw new ElectronCheckError(`the app's icon cannot be written into the electron.exe of ${zipName}, so the pin cannot hold the hash of Court Bundler.exe: ${error.message}`);
      }
    }
    pin.verifiedOn = verifiedOn;
    // Write the pin to its temporary name first, so a pin that cannot be written fails before the
    // unpacked folder is put in place. Then put both in place, and take the folder out again if the
    // last rename fails, so a rerun does not meet a destination that is not empty.
    fs.mkdirSync(path.dirname(pinPath), { recursive: true });
    pinTmp = `${pinPath}.tmp`;
    fs.writeFileSync(pinTmp, `${JSON.stringify(pin, null, 2)}\n`);
    if (fs.existsSync(dest)) fs.rmdirSync(dest);
    fs.renameSync(staging, dest);
    placed = true;
    fs.renameSync(pinTmp, pinPath);
    return pin;
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    if (placed) fs.rmSync(dest, { recursive: true, force: true });
    if (pinTmp) fs.rmSync(pinTmp, { force: true });
    throw error;
  }
}

module.exports = { DEFAULT_VERSION, PIN_COMMAND, ElectronCheckError, parseShasums, checkElectron, localDay, sha256 };
