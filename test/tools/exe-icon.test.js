'use strict';

// The icon written into a Windows program (build issue 233, tools/lib/exe-icon.js), on the small program
// test/tools/pe-helper.js makes by hand. What is written is read back by the helper's own reader, not the
// module's: the program's icon is the icon file byte for byte, every other resource keeps its bytes,
// and the sections after the resource section keep their bytes and their place in memory. A program
// the write does not read whole, or where something else would have to move, is refused and nothing
// is written. With CB_ELECTRON set, the last case does the same on the pinned electron.exe.
// The module has two writes. writeExeIcon is the build's: it takes the six frames Court Bundler.exe
// carries and no other frame of the file (ruling 9), and the cases on the app's icon and on a refused
// program use it. writeWholeIcon writes every frame of a file, and the cases on a small icon of other
// sizes use it.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./helpers');
const { ICON, readIco } = require('../../tools/lib/icon');
const { ExeIconError, readExeIcon, writeExeIcon, writeWholeIcon } = require('../../tools/lib/exe-icon');
const { PIN_COMMAND } = require('../../tools/lib/electron');
const { OLD_ICON, FILE_ALIGNMENT, SECTION_ALIGNMENT, EXE_SIZES, solidIcon, solidBitmap, icoOf, partsOf, resourcesFor, makeExe, headersOf, resourcesOf, iconOf, exeIconOf } = require('./pe-helper');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const APP_ICON = fs.readFileSync(path.join(root, ICON));
// The app's icon is longer than the one the synthetic program starts with, and this one shorter.
const SHORT_ICON = solidIcon([16, 24], 0xc0);
const ICONS = [
  ['the app\'s icon, which is longer', APP_ICON],
  ['an icon of two small frames, which is shorter', SHORT_ICON],
  ['the icon the program already holds', OLD_ICON],
];
const section = (exe, name) => headersOf(exe).sections.find((s) => s.name === name);
const bytesOf = (exe, name) => exe.subarray(section(exe, name).raw, section(exe, name).raw + section(exe, name).rawSize);
const others = (exe) => resourcesOf(exe).filter((r) => r.type !== 3 && r.type !== 14).map(({ type, name, lang, data }) => ({ type, name, lang, data: data.toString('hex') }));

test('the icon read from a program made by hand is the icon file its frames and group came from', () => {
  assert.deepEqual(readExeIcon(makeExe()), OLD_ICON);
  assert.deepEqual(readExeIcon(makeExe({ resources: resourcesFor(APP_ICON) })), APP_ICON);
});

test('the icon written into a program reads back as the icon file byte for byte', () => {
  for (const [what, ico] of ICONS) {
    const built = writeWholeIcon(makeExe(), ico);
    assert.deepEqual(iconOf(built), ico, what);
    assert.deepEqual(readExeIcon(built), ico, what);
    // The frames are numbered from 1 in the icon file's order, each in the language the old icon had.
    const frames = resourcesOf(built).filter((r) => r.type === 3);
    assert.deepEqual(frames.map((r) => [r.name, r.lang]), partsOf(ico).frames.map((_, i) => [i + 1, 1033]), what);
    assert.deepEqual(resourcesOf(built).filter((r) => r.type === 14).map((r) => [r.name, r.lang]), [[1, 1033]], what);
  }
});

// Build issue 233, ruling 9: Court Bundler.exe takes the icon file's frames of 16, 24, 32, 48, 64 and 256 px, chosen by
// size, and leaves every other frame to the windows, which are given the whole file. So a frame of another size added
// to the icon file, one of 20 px in these cases, changes neither the exe nor its pinned hash.
test('the icon write for the exe takes the six frames the exe carries from an icon file that holds more and leaves the others out', () => {
  const six = solidIcon(EXE_SIZES, 0x77);
  const alone = writeExeIcon(makeExe(), six);
  assert.deepEqual(iconOf(alone), six);
  // A file of the six frames alone gives the same program by either write.
  assert.deepEqual(writeWholeIcon(makeExe(), six), alone);
  for (const [what, sizes] of [
    ['a frame of 20 px more, among the six', [16, 20, 24, 32, 48, 64, 256]],
    ['two frames more, after the six', [...EXE_SIZES, 20, 40]],
    ['the frames in another order', [256, 20, 64, 16, 48, 24, 32]],
  ]) {
    const ico = solidIcon(sizes, 0x77);
    assert.deepEqual(exeIconOf(ico), six, `${what}: the helper's own choice of the six`);
    const built = writeExeIcon(makeExe(), ico);
    assert.deepEqual(readIco(iconOf(built)).map((f) => f.width), EXE_SIZES, what);
    assert.deepEqual(iconOf(built), six, what);
    // The program is the one the six frames alone give, so its hash does not follow a frame the exe leaves out.
    assert.deepEqual(built, alone, what);
  }
  // The app's own icon file, whatever frames it holds beside the six.
  assert.deepEqual(iconOf(writeExeIcon(makeExe(), APP_ICON)), exeIconOf(APP_ICON));
  assert.deepEqual(readIco(iconOf(writeExeIcon(makeExe(), APP_ICON))).map((f) => f.width), [16, 24, 32, 48, 64, 256]);
});

test('the icon write for the exe refuses an icon file that lacks one of the six frames or holds two of one size', () => {
  const holds = (count, size) => new RegExp(`^the icon file holds ${count} frames of ${size} px, where Court Bundler\\.exe takes one of each of 16, 24, 32, 48, 64 and 256 px$`);
  for (const size of EXE_SIZES) {
    assertRefusals([[`an icon file with no frame of ${size} px`, makeExe(), holds(0, size)]], solidIcon(EXE_SIZES.filter((s) => s !== size), 0x77));
  }
  assertRefusals([['a frame of 20 px where the one of 24 px would be', makeExe(), holds(0, 24)]], solidIcon([16, 20, 32, 48, 64, 256], 0x77));
  assertRefusals([['an icon file of two small frames, where the first size it lacks is named', makeExe(), holds(0, 32)]], SHORT_ICON);
  assertRefusals([['two frames of 16 px', makeExe(), holds(2, 16)]], solidIcon([16, ...EXE_SIZES], 0x77));
  assertRefusals([['three frames of 256 px', makeExe(), holds(3, 256)]], solidIcon([...EXE_SIZES, 256, 256], 0x77));
});

// A frame is of a size when it is that many px wide and as many high. tools/lib/icon.js writes square frames only,
// and its reader takes a frame of any shape, so a file made by other hands may hold one of 16 px by 32.
test('the icon write for the exe takes no frame that is not square as one of the six', () => {
  const holds = (size) => new RegExp(`^the icon file holds 0 frames of ${size} px, where Court Bundler\\.exe takes one of each of 16, 24, 32, 48, 64 and 256 px$`);
  const six = solidIcon(EXE_SIZES, 0x77);
  const square = partsOf(six).frames.map((image, i) => ({ width: EXE_SIZES[i], height: EXE_SIZES[i], image }));
  assert.deepEqual(icoOf(square), six, "the helper's icon file of the six square frames");
  const tall = { width: 16, height: 32, image: solidBitmap(16, 32, 0x77) };
  const wide = { width: 32, height: 16, image: solidBitmap(32, 16, 0x77) };
  // Beside the six, the two are left out as any other frame is.
  const beside = icoOf([tall, ...square, wide]);
  assert.deepEqual(readIco(beside).map((f) => [f.width, f.height]), [[16, 32], ...EXE_SIZES.map((size) => [size, size]), [32, 16]]);
  assert.deepEqual(iconOf(writeExeIcon(makeExe(), beside)), six);
  assert.deepEqual(exeIconOf(beside), six);
  // In place of a square frame, neither is a frame of that size, and the file is refused as one that lacks it.
  const tallInstead = icoOf([tall, ...square.slice(1)]);
  const wideInstead = icoOf([...square.slice(0, 2), wide, ...square.slice(3)]);
  for (const ico of [tallInstead, wideInstead]) assert.equal(readIco(ico).length, 6);
  assertRefusals([['a frame of 16 px by 32 where the one of 16 px would be', makeExe(), holds(16)]], tallInstead);
  assertRefusals([['a frame of 32 px by 16 where the one of 32 px would be', makeExe(), holds(32)]], wideInstead);
  // The frame of 256 px is listed as 0 by 0, and one of 256 px by 16 as 0 by 16.
  const flat = icoOf([...square.slice(0, 5), { width: 256, height: 16, image: solidBitmap(256, 16, 0x77) }]);
  assert.deepEqual(readIco(flat).map((f) => [f.width, f.height]).at(-1), [256, 16]);
  assertRefusals([['a frame of 256 px by 16 where the one of 256 px would be', makeExe(), holds(256)]], flat);
});

test('every other resource of the program keeps its bytes when the icon is written', () => {
  const exe = makeExe();
  assert.equal(others(exe).length, 4);
  for (const [what, ico] of ICONS) assert.deepEqual(others(writeWholeIcon(exe, ico)), others(exe), what);
});

test('the sections after the resource section keep their bytes and their place in memory and the headers say where they lie in the file', () => {
  const exe = makeExe();
  const was = headersOf(exe);
  const moves = [];
  for (const [what, ico] of ICONS) {
    const built = writeWholeIcon(exe, ico);
    const now = headersOf(built);
    const rsrc = section(built, '.rsrc');
    const moved = rsrc.rawSize - section(exe, '.rsrc').rawSize;
    moves.push(Math.sign(moved));
    assert.equal(built.length, exe.length + moved, what);
    assert.deepEqual(section(built, '.text'), section(exe, '.text'), what);
    assert.deepEqual(bytesOf(built, '.text'), bytesOf(exe, '.text'), what);
    assert.deepEqual(section(built, '.reloc'), { ...section(exe, '.reloc'), raw: section(exe, '.reloc').raw + moved }, what);
    assert.deepEqual(bytesOf(built, '.reloc'), bytesOf(exe, '.reloc'), what);
    assert.equal(section(built, '.reloc').raw + section(built, '.reloc').rawSize, built.length, what);
    // The resource section stays where it was, in the file and in memory, and its three sizes are its new ones.
    assert.deepEqual([rsrc.va, rsrc.raw], [section(exe, '.rsrc').va, section(exe, '.rsrc').raw], what);
    assert.equal(rsrc.rawSize, Math.ceil(rsrc.vsize / FILE_ALIGNMENT) * FILE_ALIGNMENT, what);
    assert.deepEqual(now.resources, { va: was.resources.va, size: rsrc.vsize }, what);
    const end = Math.max(...resourcesOf(built).map((r) => r.at + r.data.length));
    assert.equal(rsrc.vsize, Math.ceil(end / 8) * 8, what);
    assert.ok(built.subarray(rsrc.raw + end, rsrc.raw + rsrc.rawSize).every((byte) => byte === 0), what);
    assert.equal(now.imageSize, was.imageSize, what);
    assert.equal(now.initialised, was.initialised + moved, what);
    // Nothing else of the headers changes: with those five fields put back, the bytes before the resource section are as they were.
    const head = Buffer.from(built.subarray(0, rsrc.raw));
    for (const at of [0x98 + 8, 0x98 + 132, 0x188 + 40 + 8, 0x188 + 40 + 16, 0x188 + 80 + 20]) head.writeUInt32LE(exe.readUInt32LE(at), at);
    assert.deepEqual(head, exe.subarray(0, rsrc.raw), what);
  }
  assert.deepEqual(moves, [1, -1, 0], 'the three icons grow the section in the file, shrink it and leave it as long');
});

test('a resource section not marked as initialised data leaves the total of such data in the header as it was', () => {
  const unmarked = changed((exe, at) => void exe.writeUInt32LE(exe.readUInt32LE(at.rsrcHeader + 36) & ~0x40, at.rsrcHeader + 36));
  const built = writeExeIcon(unmarked, APP_ICON);
  assert.notEqual(section(built, '.rsrc').rawSize, section(unmarked, '.rsrc').rawSize);
  assert.equal(headersOf(built).initialised, headersOf(unmarked).initialised);
  assert.deepEqual(iconOf(built), exeIconOf(APP_ICON));
});

test('the icon written into the program it came from gives that program back byte for byte', () => {
  const exe = makeExe();
  assert.deepEqual(writeWholeIcon(exe, OLD_ICON), exe);
  assert.deepEqual(writeWholeIcon(writeExeIcon(exe, APP_ICON), OLD_ICON), exe);
});

test('the same program and icon give the same bytes each time and the program given is left as it was', () => {
  const exe = makeExe();
  const before = Buffer.from(exe);
  const first = writeExeIcon(exe, APP_ICON);
  assert.deepEqual(exe, before);
  assert.deepEqual(writeExeIcon(Buffer.from(exe), Buffer.from(APP_ICON)), first);
  assert.notDeepEqual(first, exe);
});

// Build issue 233, ruling 4, where no Electron is at hand: the pinned hash of Court Bundler.exe was worked out by this
// code, so a change to what it writes makes that pin stale though the icon file is as it was. The hash here is of the
// program made by hand with a small icon of two frames written into it, as the code wrote it when the pin was written.
// With the pinned electron.exe at hand, test/tools/check-electron.test.js holds the pin to the bytes themselves.
test('the icon write gives the bytes it gave when the committed pin of Court Bundler.exe was written', () => {
  const built = sha256(writeWholeIcon(makeExe(), solidIcon([16, 32], 0x5a)));
  assert.equal(
    built,
    '8db35b620037fca52f95bac99e130af5f9616d52cde5a3747a243dc61aeb4521',
    `tools/lib/exe-icon.js writes other bytes than it did when tools/electron-pin.json was written, so the pin's courtBundlerExeSha256 may be stale. Write the pin again with: ${PIN_COMMAND}. Then put ${built} in this test`,
  );
  assert.equal(PIN_COMMAND, 'node tools/check-electron <download folder> --dest <new folder>');
});

// Each case: what is wrong, the program, and the refusal. Every refusal is an ExeIconError of one line. The write is
// the exe's own, of the six frames, but for an icon that is not of those six sizes, which is given with writeWholeIcon.
function assertRefusals(cases, ico = APP_ICON, write = writeExeIcon) {
  for (const [what, exe, pattern] of cases) {
    assert.throws(
      () => write(exe, ico),
      (error) => {
        assert.ok(error instanceof ExeIconError, `${what}: ${error.stack}`);
        assert.match(error.message, pattern, what);
        assert.doesNotMatch(error.message, /\n/, what);
        return true;
      },
      what,
    );
  }
}
const changed = (change) => makeExe({ change: (exe, at) => change(exe, at) || exe });

test('the icon write refuses bytes that are not a whole 64-bit Windows program', () => {
  assertRefusals([
    ['bytes that do not start MZ', Buffer.from('synthetic electron.exe bytes, long enough to hold the first header of a program'), /^not a 64-bit Windows program this code reads: its first 2 bytes are not MZ$/],
    ['a file of 10 bytes', Buffer.from('MZ12345678'), /its first 2 bytes are not MZ$/],
    ['an empty file', Buffer.alloc(0), /its first 2 bytes are not MZ$/],
    ['no PE header where the first header says', changed((exe, at) => void exe.write('XX', at.pe, 'latin1')), /it has no PE header$/],
    ['a PE header that would lie past the end', changed((exe) => void exe.writeUInt32LE(exe.length - 8, 0x3c)), /it has no PE header$/],
    ['a PE header that would start past the end', changed((exe) => void exe.writeUInt32LE(exe.length + 64, 0x3c)), /it has no PE header$/],
    ['a file cut inside its PE header', changed((exe, at) => exe.subarray(0, at.pe + 30)), /it has no PE header$/],
    ['a 32-bit program', changed((exe, at) => void exe.writeUInt16LE(0x10b, at.optional)), /its header is not the 64-bit one$/],
    ['a file cut inside its list of sections', changed((exe, at) => exe.subarray(0, at.table + 60)), /its headers are cut short$/],
    ['a header with too few directories to hold the debug data', changed((exe, at) => void exe.writeUInt32LE(6, at.optional + 108)), /its headers are cut short$/],
    ['a header whose directories run into the list of sections', changed((exe, at) => void exe.writeUInt32LE(17, at.optional + 108)), /its headers are cut short$/],
    ['a section that lies past the end of the file', changed((exe, at) => void exe.writeUInt32LE(exe.length, at.relocHeader + 20)), /its section \.reloc lies outside the file$/],
    ['a section that lies over the headers', changed((exe, at) => void exe.writeUInt32LE(at.table, at.relocHeader + 20)), /its section \.reloc lies outside the file$/],
  ]);
});

test('the icon write refuses a program with no resource section', () => {
  assertRefusals([
    ['no resource directory', changed((exe, at) => void exe.writeUInt32LE(0, at.optional + 128)), /^the program has no resource section$/],
    ['a resource directory where no section starts', changed((exe, at) => void exe.writeUInt32LE(at.rsrcVa + 8, at.optional + 128)), /^the program has no resource section$/],
  ]);
  // A section longer in memory than in the file would be read into the bytes of the section after it.
  const long = changed((exe, at) => void exe.writeUInt32LE(exe.readUInt32LE(at.rsrcHeader + 16) + 8, at.rsrcHeader + 8));
  assertRefusals([['a resource section longer in memory than in the file', long, /^the program's resource section is \d+ bytes in memory and holds \d+ in the file$/]]);
  assert.throws(() => readExeIcon(long), ExeIconError);
});

test('the icon write refuses a program where something besides the sections would have to move', () => {
  assertRefusals([
    ['a signature', changed((exe, at) => void exe.writeUInt32LE(8, at.optional + 112 + 8 * 4 + 4)), /^the program is signed, and a change to it would leave the signature false$/],
    ['a signature given by its place alone', changed((exe, at) => void exe.writeUInt32LE(exe.length, at.optional + 112 + 8 * 4)), /^the program is signed/],
    ['a checksum', changed((exe, at) => void exe.writeUInt32LE(77, at.optional + 64)), /^the program holds the checksum 77, which this code does not work out again$/],
    ['a symbol table', changed((exe, at) => void exe.writeUInt32LE(4096, at.pe + 12)), /^the program holds a symbol table, line numbers or relocations of a section by their place in the file$/],
    ['relocations of a section', changed((exe, at) => void exe.writeUInt32LE(4096, at.relocHeader + 24)), /^the program holds a symbol table, line numbers or relocations/],
    ['line numbers of a section', changed((exe, at) => void exe.writeUInt32LE(4096, at.relocHeader + 28)), /^the program holds a symbol table, line numbers or relocations/],
    ['bytes after the last section', Buffer.concat([makeExe(), Buffer.alloc(4, 1)]), /^the program holds 4 bytes after its last section$/],
    ['a section that shares bytes with the resource section', changed((exe, at) => void exe.writeUInt32LE(at.rsrc, at.table + 20)), /^another section of the program shares bytes of the file with its resource section$/],
    ['debug data after the resource section', changed((exe, at) => void exe.writeUInt32LE(at.reloc, at.text + 24)), /^the program holds debug data that lies in the file at or after its resource section$/],
    ['debug data that runs into the resource section', changed((exe, at) => void exe.writeUInt32LE(at.rsrc - 15, at.text + 24)), /^the program holds debug data that lies in the file at or after its resource section$/],
    ['a list of debug data that lies in no section', changed((exe, at) => void exe.writeUInt32LE(0x7000000, at.optional + 112 + 8 * 6)), /^the program's list of debug data is not whole in one section$/],
    ['a list of debug data that is not whole entries', changed((exe, at) => void exe.writeUInt32LE(27, at.optional + 112 + 8 * 6 + 4)), /^the program's list of debug data is not whole in one section$/],
  ]);
  // Debug data that ends where the resource section starts lies before it, and is left alone.
  const ends = changed((exe, at) => void exe.writeUInt32LE(at.rsrc - 16, at.text + 24));
  assert.deepEqual(iconOf(writeExeIcon(ends, APP_ICON)), exeIconOf(APP_ICON));
});

// The write makes the resource section a whole number of the units the header gives for the file (FileAlignment), and
// moves the sections after it by the change in its length. So a section that was no whole number of them would leave
// the sections after it off that boundary, and a unit of 0 gives no length at all.
test('the icon write refuses a resource section whose length in the file is not a whole number of the units the sections are laid out in', () => {
  const units = (size, unit) => new RegExp(`^the program's resource section is ${size} bytes in the file, where the program lays its sections out in units of ${unit} bytes, so the sections after it would not stay on that boundary$`);
  const { vsize, rawSize } = section(makeExe(), '.rsrc');
  assert.equal(rawSize % FILE_ALIGNMENT, 0);
  assert.notEqual(vsize % FILE_ALIGNMENT, 0, 'the synthetic resource section ends between two boundaries');
  assertRefusals([
    ['a section that ends in the file where its bytes end', changed((exe, at) => void exe.writeUInt32LE(vsize, at.rsrcHeader + 16)), units(vsize, FILE_ALIGNMENT)],
    ['a unit the section is no whole number of', changed((exe, at) => void exe.writeUInt32LE(rawSize + FILE_ALIGNMENT, at.optional + 36)), units(rawSize, rawSize + FILE_ALIGNMENT)],
    ['a unit of 0 bytes', changed((exe, at) => void exe.writeUInt32LE(0, at.optional + 36)), units(rawSize, 0)],
  ]);
});

test('the icon write refuses resource tables it does not read', () => {
  const first = (exe, at) => at.rsrc + (exe.readUInt32LE(at.rsrc + 20) - 0x80000000);
  const second = (exe, at) => at.rsrc + (exe.readUInt32LE(first(exe, at) + 20) - 0x80000000);
  const entry = (exe, at) => at.rsrc + exe.readUInt32LE(second(exe, at) + 20);
  assertRefusals([
    ['a first table with more entries than the section holds', changed((exe, at) => void exe.writeUInt16LE(5000, at.rsrc + 14)), /^a resource table at byte 0 of the resource section runs past its end$/],
    ['a table that starts past the end of the section', changed((exe, at) => void exe.writeUInt32LE(0x80100000, at.rsrc + 20)), /^a resource table at byte 1048576 of the resource section runs past its end$/],
    ['a resource named by text', changed((exe, at) => void exe.writeUInt16LE(1, first(exe, at) + 12)), /^a resource named by text, where this code reads the ones named by number$/],
    ['a type that leads straight to a resource', changed((exe, at) => void exe.writeUInt32LE(exe.readUInt32LE(second(exe, at) + 20), at.rsrc + 20)), /^resources that are not laid out by type, then name, then language$/],
    ['a language that leads to a fourth table', changed((exe, at) => void exe.writeUInt32LE(0x80000000, second(exe, at) + 20)), /^resources that are not laid out by type, then name, then language$/],
    ['an entry that starts past the end of the section', changed((exe, at) => void exe.writeUInt32LE(0x100000, second(exe, at) + 20)), /^a resource entry at byte 1048576 of the resource section runs past its end$/],
    ['a resource whose bytes end past the section', changed((exe, at) => void exe.writeUInt32LE(0x100000, entry(exe, at) + 4)), /^a resource whose 1048576 bytes lie outside the resource section$/],
    ['a resource whose bytes start before the section', changed((exe, at) => void exe.writeUInt32LE(at.rsrcVa - 8, entry(exe, at))), /^a resource whose 308 bytes lie outside the resource section$/],
  ]);
});

test('the icon write refuses a resource section that is not laid out as it writes one', () => {
  const LAID = /^the program's resource section is not laid out as this code writes one, so it is left as it is$/;
  const gap = resourcesOf(makeExe()).find((r) => r.data.length % 8 !== 0);
  const reserved = changed((exe, at) => {
    const types = at.rsrc + (exe.readUInt32LE(at.rsrc + 20) - 0x80000000);
    const names = at.rsrc + (exe.readUInt32LE(types + 20) - 0x80000000);
    exe.writeUInt32LE(1, at.rsrc + exe.readUInt32LE(names + 20) + 12);
  });
  assertRefusals([
    ['a byte that is not 0 in the fill after a resource', changed((exe, at) => void (exe[at.rsrc + gap.at + gap.data.length] = 1)), LAID],
    ['a table with a time in it', changed((exe, at) => void exe.writeUInt32LE(1, at.rsrc + 4)), LAID],
    ['a directory that gives the section another size than its header', changed((exe, at) => void exe.writeUInt32LE(headersOf(exe).resources.size - 8, at.optional + 132)), LAID],
    ['a byte that is not 0 between the section\'s size in memory and its end in the file', changed((exe, at) => void (exe[at.reloc - 1] = 1)), LAID],
    // An entry's last 4 bytes are kept for later use and hold 0.
    ['an entry whose last 4 bytes are not 0', reserved, LAID],
  ]);
});

test('the icon write refuses a program whose icon is not one group and the frames it lists', () => {
  const base = resourcesFor();
  const group = base.find((r) => r.type === 14);
  const withGroup = (data) => makeExe({ resources: base.map((r) => (r === group ? { ...r, data } : r)) });
  const relisted = (change) => {
    const data = Buffer.from(group.data);
    change(data);
    return withGroup(data);
  };
  assertRefusals([
    ['no icon group', makeExe({ resources: base.filter((r) => r.type !== 14) }), /^the program holds 0 icon groups, where this code writes the icon of a program with one$/],
    ['two icon groups', makeExe({ resources: [...base, { ...group, name: 2 }] }), /^the program holds 2 icon groups/],
    ['an icon group in two languages', makeExe({ resources: [...base, { ...group, lang: 2057 }] }), /^the program holds 2 icon groups/],
    ['an icon group too short to list a frame', withGroup(group.data.subarray(0, 6)), /^the program's icon group is not a list of frames$/],
    ['an icon group cut inside its first 6 bytes', withGroup(group.data.subarray(0, 4)), /^the program's icon group is not a list of frames$/],
    ['an icon group that lists no frame in a program that holds none', makeExe({ resources: base.filter((r) => r.type !== 3).map((r) => (r === group ? { ...r, data: Buffer.from([0, 0, 1, 0, 0, 0]) } : r)) }), /^the program's icon group is not a list of frames$/],
    ['an icon group that says it is a cursor', relisted((data) => void data.writeUInt16LE(2, 2)), /^the program's icon group is not a list of frames$/],
    ['an icon group whose first 2 bytes are not 0', relisted((data) => void data.writeUInt16LE(1, 0)), /^the program's icon group is not a list of frames$/],
    ['an icon group that counts more frames than it lists', relisted((data) => void data.writeUInt16LE(5, 4)), /^the program's icon group is not a list of frames$/],
    ['a frame the group lists and the program does not hold', makeExe({ resources: base.filter((r) => !(r.type === 3 && r.name === 2)) }), /^the program's icon group lists frame 2, which the program does not hold once, in one language$/],
    ['a frame held in two languages', makeExe({ resources: [...base, { ...base.find((r) => r.type === 3 && r.name === 2), lang: 2057 }] }), /^the program's icon group lists frame 2, which the program does not hold once, in one language$/],
    ['a frame the group lists twice', relisted((data) => void data.writeUInt16LE(1, 6 + 14 + 12)), /^the program's icon group lists frame 1, which the program does not hold once, in one language$/],
    ['a frame the group does not list', makeExe({ resources: [...base, { ...base.find((r) => r.type === 3 && r.name === 2), name: 9 }] }), /^the program holds 5 icon frames, and its icon group lists 4$/],
  ]);
});

test('the icon write refuses an icon that changes the room the resource section takes in memory', () => {
  const big = solidIcon([16, 128], 0x30);
  const fits = makeExe();
  const full = makeExe({ resources: resourcesFor(big) });
  assert.equal(Math.ceil(section(fits, '.rsrc').vsize / SECTION_ALIGNMENT), 1);
  assert.equal(Math.ceil(section(full, '.rsrc').vsize / SECTION_ALIGNMENT), 2);
  assertRefusals([['an icon too long for the room', fits, /^the icon makes the program's resource section \d+ bytes, where it was \d+, and it would then take 131072 bytes in memory, where it took 65536\. Every section after it would move, and this code moves none$/]], big, writeWholeIcon);
  assertRefusals([['an icon that leaves room unused', full, /^the icon makes the program's resource section \d+ bytes, where it was \d+, and it would then take 65536 bytes in memory, where it took 131072\. /]], SHORT_ICON, writeWholeIcon);
});

test('the icon write refuses an icon file that the icon reader refuses', () => {
  assertRefusals([['bytes that are no icon file', makeExe(), /^the icon to write is not an icon file this code reads: not an icon file: its first 4 bytes are not 0 0 1 0$/]], Buffer.from('not an icon'));
  // The committed icon file with its last byte gone, so its last frame lies outside it. The file's header holds the count
  // of its frames at byte 4, and the refusal names the last one by that count, whatever it is.
  const cut = APP_ICON.subarray(0, APP_ICON.length - 1);
  assertRefusals([['an icon file cut short', makeExe(), new RegExp(`^the icon to write is not an icon file this code reads: frame ${APP_ICON.readUInt16LE(4)} of the icon file lies outside it$`)]], cut);
  // A fault that is no refusal of the icon reader, here an icon that is no bytes at all, comes out as itself.
  assert.throws(() => writeExeIcon(makeExe(), undefined), (error) => error instanceof TypeError && !(error instanceof ExeIconError));
});

// The pinned Electron's own electron.exe, where it is at hand: the file tools/check-electron unpacked.
const ELECTRON = process.env.CB_ELECTRON;
const PIN = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'electron-pin.json'), 'utf8'));

test("on the pinned electron.exe the icon reads back byte for byte and nothing else of the program changes but where its last section lies in the file", { skip: ELECTRON ? false : 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>' }, () => {
  const exe = fs.readFileSync(ELECTRON);
  assert.equal(sha256(exe), PIN.electronExeSha256, `${ELECTRON} is not the pinned electron.exe`);
  const built = writeExeIcon(exe, APP_ICON);
  assert.deepEqual(iconOf(built), exeIconOf(APP_ICON));
  assert.deepEqual(others(built), others(exe));
  const rsrc = section(built, '.rsrc');
  const moved = rsrc.rawSize - section(exe, '.rsrc').rawSize;
  assert.equal(built.length, exe.length + moved);
  const was = headersOf(exe);
  const now = headersOf(built);
  assert.equal(now.imageSize, was.imageSize);
  assert.deepEqual(now.sections.map((s) => [s.name, s.va]), was.sections.map((s) => [s.name, s.va]));
  for (const s of was.sections) {
    if (s.name === '.rsrc') continue;
    const after = now.sections.find((n) => n.name === s.name);
    assert.deepEqual(after, { ...s, raw: s.raw > rsrc.raw ? s.raw + moved : s.raw }, s.name);
    assert.ok(built.subarray(after.raw, after.raw + after.rawSize).equals(exe.subarray(s.raw, s.raw + s.rawSize)), `the bytes of ${s.name}`);
  }
});
