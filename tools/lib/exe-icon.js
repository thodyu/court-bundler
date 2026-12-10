'use strict';

// The icon inside Court Bundler.exe (build issue 233, ruling 1). The portable build writes six frames of the
// app's icon file into Electron's electron.exe, in place of Electron's own icon, so File Explorer shows
// the Court Bundler mark on the file. This module writes them, with no package and no system tool
// (ruling 5), from the bytes of the two files and nothing else, so the same electron.exe and the same
// icon file give the same exe on any machine (ruling 3).
//
// The exe takes six frames of the icon file, the ones of EXE_FRAMES, chosen by size (ruling 9). A frame
// of any other size stays in the file for the windows, which are given the whole file at run time, and
// is not written into the exe, so it changes neither the exe nor its pinned hash. writeExeIcon writes
// those six, and it is what the build and the pin call. writeWholeIcon writes every frame of the file
// it is given.
//
// A Windows program keeps its resources (icons, cursors, the version, the manifest) in one section:
// tables that name each resource by type, name and language, an entry for each that says where its
// bytes lie, and the bytes. Either write reads the whole section, puts its frames of the icon file in
// place of the frames the program's one icon group lists, and writes the whole section again, laid
// out as the linker laid out the one it read: the tables level by level, the entries, then each
// resource's bytes on a boundary of 8, in the order they lay in. Before it changes anything it
// writes the section it read in that layout, and refuses unless the bytes come out as they were, so
// every byte of the old section is one this code read and placed.
//
// The new section may be longer or shorter in the file than the old one. The sections after it keep
// their bytes and their place in memory, and only where they lie in the file moves, which the
// section table records. These programs are refused, since something else in them would have to
// move or be worked out again: one whose new section would not take the room in memory the old one
// took, a signed one, one with a checksum, a symbol table, line numbers or relocations of a section,
// bytes after its last section, a section that shares bytes of the file with the resource section,
// a resource section whose length in the file is not a whole number of the units the header gives
// for the file, or debug data that lies in the file at or after the resource section.

const { IconError, readIco } = require('./icon');

// The sizes, in px, of the frames Court Bundler.exe carries (build issue 233, ruling 9): the frames the
// app's icon file held when the icon was first written into the exe.
const EXE_FRAMES = [16, 24, 32, 48, 64, 256];

const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const TABLE = 0x80000000;
// A section that holds initialised data, whose length in the file the header's total counts.
const INITIALISED = 0x40;

class ExeIconError extends Error {}
const refuse = (message) => {
  throw new ExeIconError(message);
};

const align = (n, to) => Math.ceil(n / to) * to;

// The headers of a 64-bit Windows program: where its fields lie, its sections and its resource
// section. Refused when the bytes are not such a program, or are cut short, or the program has no
// resource section, or one that is longer in memory than in the file.
function readProgram(exe) {
  const not = (why) => refuse(`not a 64-bit Windows program this code reads: ${why}`);
  if (exe.length < 0x40 || exe.readUInt16LE(0) !== 0x5a4d) not('its first 2 bytes are not MZ');
  const pe = exe.readUInt32LE(0x3c);
  const optional = pe + 24;
  if (optional + 112 > exe.length || exe.readUInt32LE(pe) !== 0x4550) not('it has no PE header');
  if (exe.readUInt16LE(optional) !== 0x20b) not('its header is not the 64-bit one');
  const directories = exe.readUInt32LE(optional + 108);
  const table = optional + exe.readUInt16LE(pe + 20);
  const count = exe.readUInt16LE(pe + 6);
  // The directories this code reads are the resources (2), the signature (4) and the debug data (6).
  if (directories < 7 || optional + 112 + 8 * directories > table || table + 40 * count > exe.length) not('its headers are cut short');
  const directory = (i) => ({ rva: exe.readUInt32LE(optional + 112 + 8 * i), size: exe.readUInt32LE(optional + 116 + 8 * i) });
  const sections = [];
  for (let i = 0; i < count; i += 1) {
    const header = table + 40 * i;
    sections.push({
      header,
      name: exe.toString('latin1', header, header + 8).replace(/\0+$/, ''),
      vsize: exe.readUInt32LE(header + 8),
      va: exe.readUInt32LE(header + 12),
      rawSize: exe.readUInt32LE(header + 16),
      raw: exe.readUInt32LE(header + 20),
      relocations: exe.readUInt32LE(header + 24),
      lines: exe.readUInt32LE(header + 28),
      flags: exe.readUInt32LE(header + 36),
    });
  }
  for (const s of sections) {
    if (s.rawSize && (s.raw < table + 40 * count || s.raw + s.rawSize > exe.length)) not(`its section ${s.name} lies outside the file`);
  }
  const resources = directory(2);
  const section = sections.find((s) => s.va === resources.rva);
  if (!section) refuse('the program has no resource section');
  if (section.vsize > section.rawSize) refuse(`the program's resource section is ${section.vsize} bytes in memory and holds ${section.rawSize} in the file`);
  return {
    optional,
    sections,
    section,
    resources,
    signature: directory(4),
    debug: directory(6),
    symbols: exe.readUInt32LE(pe + 12),
    checksum: exe.readUInt32LE(optional + 64),
    initialised: exe.readUInt32LE(optional + 8),
    fileAlignment: exe.readUInt32LE(optional + 36),
    sectionAlignment: exe.readUInt32LE(optional + 32),
  };
}

// The resources of a section that lies at va in memory, as tables of three levels, the type, the name
// and the language: a table is { entries }, and an entry { id, table } or, at the third level,
// { id, leaf }, a leaf being { at, data, codepage }, where at is the place of its bytes in the section.
// Refused when a table or an entry runs past the section, a resource is named by text, the levels
// are not those three, or a resource's bytes lie outside the section.
function readTable(section, va, at = 0, level = 0) {
  if (at + 16 > section.length || at + 16 + 8 * section.readUInt16LE(at + 14) > section.length) refuse(`a resource table at byte ${at} of the resource section runs past its end`);
  if (section.readUInt16LE(at + 12) !== 0) refuse('a resource named by text, where this code reads the ones named by number');
  const entries = [];
  for (let i = 0; i < section.readUInt16LE(at + 14); i += 1) {
    const id = section.readUInt32LE(at + 16 + 8 * i);
    const to = section.readUInt32LE(at + 20 + 8 * i);
    if (to >= TABLE !== level < 2) refuse('resources that are not laid out by type, then name, then language');
    if (to >= TABLE) {
      entries.push({ id, table: readTable(section, va, to - TABLE, level + 1) });
    } else {
      if (to + 16 > section.length) refuse(`a resource entry at byte ${to} of the resource section runs past its end`);
      const place = section.readUInt32LE(to) - va;
      const size = section.readUInt32LE(to + 4);
      if (place < 0 || place + size > section.length) refuse(`a resource whose ${size} bytes lie outside the resource section`);
      entries.push({ id, leaf: { at: place, data: section.subarray(place, place + size), codepage: section.readUInt32LE(to + 8) } });
    }
  }
  return { entries };
}

// The bytes of a resource section holding the tables given, for a section that lies at va in memory:
// the tables level by level, the entries in the tables' order, then each resource's bytes on a
// boundary of 8, in the order of their old places, and the whole filled out to a boundary of 8.
function writeTable(root, va) {
  const types = root.entries.map((e) => e.table);
  const names = types.flatMap((t) => t.entries.map((e) => e.table));
  const leaves = names.flatMap((t) => t.entries.map((e) => e.leaf));
  const place = new Map();
  let at = 0;
  for (const table of [root, ...types, ...names]) {
    place.set(table, at);
    at += 16 + 8 * table.entries.length;
  }
  for (const leaf of leaves) {
    place.set(leaf, at);
    at += 16;
  }
  const bytes = new Map();
  // The sort keeps the tables' order for leaves of one place, as the new icon's frames are.
  for (const leaf of [...leaves].sort((a, b) => a.at - b.at)) {
    at = align(at, 8);
    bytes.set(leaf, at);
    at += leaf.data.length;
  }
  const out = Buffer.alloc(align(at, 8));
  for (const table of [root, ...types, ...names]) {
    const from = place.get(table);
    out.writeUInt16LE(table.entries.length, from + 14);
    table.entries.forEach((entry, i) => {
      out.writeUInt32LE(entry.id, from + 16 + 8 * i);
      out.writeUInt32LE(entry.table ? (TABLE + place.get(entry.table)) >>> 0 : place.get(entry.leaf), from + 20 + 8 * i);
    });
  }
  for (const leaf of leaves) {
    out.writeUInt32LE(va + bytes.get(leaf), place.get(leaf));
    out.writeUInt32LE(leaf.data.length, place.get(leaf) + 4);
    out.writeUInt32LE(leaf.codepage, place.get(leaf) + 8);
    leaf.data.copy(out, bytes.get(leaf));
  }
  return out;
}

// The program's icon in its tables: its one icon group, in one language, as the entry { id, leaf } of that
// language, and the leaves of the frames the group lists, in the list's order. Refused when the
// program has no icon group or more than one, the group is not a list of frames, or the frames the
// program holds are not the ones the list names, each once and in one language.
function iconIn(root) {
  const ofType = (id) => (root.entries.find((e) => e.id === id) || { table: { entries: [] } }).table.entries;
  const groups = ofType(RT_GROUP_ICON).flatMap((name) => name.table.entries);
  if (groups.length !== 1) refuse(`the program holds ${groups.length} icon groups, where this code writes the icon of a program with one`);
  const list = groups[0].leaf.data;
  if (list.length < 20 || list.readUInt16LE(0) !== 0 || list.readUInt16LE(2) !== 1 || list.length !== 6 + 14 * list.readUInt16LE(4)) refuse("the program's icon group is not a list of frames");
  const held = ofType(RT_ICON);
  const frames = [];
  for (let at = 6; at < list.length; at += 14) {
    const id = list.readUInt16LE(at + 12);
    const frame = held.filter((e) => e.id === id);
    if (frame.length !== 1 || frame[0].table.entries.length !== 1 || frames.includes(frame[0].table.entries[0].leaf)) refuse(`the program's icon group lists frame ${id}, which the program does not hold once, in one language`);
    frames.push(frame[0].table.entries[0].leaf);
  }
  if (held.length !== frames.length) refuse(`the program holds ${held.length} icon frames, and its icon group lists ${frames.length}`);
  return { group: groups[0], frames };
}

// The frames of an icon file, in the file's order: for each the 12 bytes that describe it, its image,
// and its size in px. The size is the width those bytes list when they list the same height, with 0
// for 256 as readIco reads them, and null for a frame that is not square, which is of no size.
// tools/lib/icon.js writes square frames only, and readIco reads a frame of any shape. Refused when
// readIco refuses the file.
function framesOf(ico) {
  try {
    readIco(ico);
  } catch (error) {
    if (!(error instanceof IconError)) throw error;
    refuse(`the icon to write is not an icon file this code reads: ${error.message}`);
  }
  const frames = [];
  for (let i = 0; i < ico.readUInt16LE(4); i += 1) {
    const at = 6 + 16 * i;
    frames.push({ size: ico[at] === ico[at + 1] ? ico[at] || 256 : null, entry: ico.subarray(at, at + 12), image: ico.subarray(ico.readUInt32LE(at + 12), ico.readUInt32LE(at + 12) + ico.readUInt32LE(at + 8)) });
  }
  return frames;
}

// The frames Court Bundler.exe takes of an icon file's frames (ruling 9): for each size of EXE_FRAMES, in
// that order, the one square frame of that size. Every other frame is left out. Refused when the file
// holds no frame of one of those sizes, or more than one, since nothing says which of them the exe would take.
function exeFrames(frames) {
  return EXE_FRAMES.map((size) => {
    const found = frames.filter((frame) => frame.size === size);
    if (found.length !== 1) refuse(`the icon file holds ${found.length} frames of ${size} px, where Court Bundler.exe takes one of each of ${EXE_FRAMES.slice(0, -1).join(', ')} and ${EXE_FRAMES.at(-1)} px`);
    return found[0];
  });
}

// The bytes of the program's resource section that hold something, which the header gives as its size in memory.
const sectionOf = (exe, { section }) => exe.subarray(section.raw, section.raw + section.vsize);

// The icon a program holds, as an icon file: the list of its one icon group, and the image of each
// frame the list names, one after the other. A frame's image is given as it lies in the program, so
// the file of a program this code wrote the icon into is the icon file it was given, byte for byte.
function readExeIcon(exe) {
  const program = readProgram(exe);
  const { group, frames } = iconIn(readTable(sectionOf(exe, program), program.section.va));
  const list = group.leaf.data;
  const head = Buffer.alloc(6 + 16 * frames.length);
  list.copy(head, 0, 0, 6);
  let offset = head.length;
  frames.forEach((frame, i) => {
    list.copy(head, 6 + 16 * i, 6 + 14 * i, 6 + 14 * i + 12);
    head.writeUInt32LE(offset, 6 + 16 * i + 12);
    offset += frame.data.length;
  });
  return Buffer.concat([head, ...frames.map((f) => f.data)]);
}

// What in the program lies by its place in the file at or after the resource section, which a
// section of another length would leave pointing at the wrong bytes. Each is refused.
function refuseWhatWouldMove(exe, program) {
  const { section, sections } = program;
  const end = section.raw + section.rawSize;
  if (program.signature.rva !== 0 || program.signature.size !== 0) refuse('the program is signed, and a change to it would leave the signature false');
  if (program.checksum !== 0) refuse(`the program holds the checksum ${program.checksum}, which this code does not work out again`);
  if (program.symbols !== 0 || sections.some((s) => s.relocations !== 0 || s.lines !== 0)) refuse('the program holds a symbol table, line numbers or relocations of a section by their place in the file');
  const last = Math.max(...sections.filter((s) => s.rawSize).map((s) => s.raw + s.rawSize));
  if (last !== exe.length) refuse(`the program holds ${exe.length - last} bytes after its last section`);
  if (sections.some((s) => s !== section && s.rawSize && s.raw < end && section.raw < s.raw + s.rawSize)) refuse('another section of the program shares bytes of the file with its resource section');
  if (program.debug.size !== 0) {
    const holder = sections.find((s) => program.debug.rva >= s.va && program.debug.rva + program.debug.size <= s.va + s.rawSize);
    if (!holder || program.debug.size % 28 !== 0) refuse("the program's list of debug data is not whole in one section");
    const list = holder.raw + program.debug.rva - holder.va;
    for (let at = list; at < list + program.debug.size; at += 28) {
      if (exe.readUInt32LE(at + 16) !== 0 && exe.readUInt32LE(at + 24) + exe.readUInt32LE(at + 16) > section.raw) refuse('the program holds debug data that lies in the file at or after its resource section');
    }
  }
}

// The program with the frames given, of framesOf or exeFrames, in place of its own icon's: a new
// buffer, the program given left as it was. Every other resource keeps its bytes, and every other
// section its bytes and its place in memory.
function withFrames(exe, frames) {
  const program = readProgram(exe);
  const { section } = program;
  refuseWhatWouldMove(exe, program);
  // The new section is made a whole number of the file's units long, and the sections after it move by
  // the change in its length. They stay on a boundary of those units only when the old length was one.
  if (section.rawSize % program.fileAlignment !== 0) {
    refuse(`the program's resource section is ${section.rawSize} bytes in the file, where the program lays its sections out in units of ${program.fileAlignment} bytes, so the sections after it would not stay on that boundary`);
  }
  const old = sectionOf(exe, program);
  const root = readTable(old, section.va);
  const spare = exe.subarray(section.raw + old.length, section.raw + section.rawSize);
  if (program.resources.size !== section.vsize || !writeTable(root, section.va).equals(old) || spare.some((byte) => byte !== 0)) {
    refuse("the program's resource section is not laid out as this code writes one, so it is left as it is");
  }

  const { group, frames: oldFrames } = iconIn(root);
  const first = Math.min(...oldFrames.map((leaf) => leaf.at));
  // An icon group starts as an icon file does: 0, then 1 for an icon, then the count of its frames.
  const list = Buffer.alloc(6 + 14 * frames.length);
  list.writeUInt16LE(1, 2);
  list.writeUInt16LE(frames.length, 4);
  frames.forEach((frame, i) => {
    frame.entry.copy(list, 6 + 14 * i);
    list.writeUInt16LE(i + 1, 6 + 14 * i + 12);
  });
  const icons = frames.map((frame, i) => ({ id: i + 1, table: { entries: [{ id: group.id, leaf: { at: first, data: frame.image, codepage: group.leaf.codepage } }] } }));
  root.entries.find((e) => e.id === RT_ICON).table.entries = icons;
  group.leaf.data = list;

  const next = writeTable(root, section.va);
  const room = (size) => align(size, program.sectionAlignment);
  if (room(next.length) !== room(section.vsize)) {
    refuse(`the icon makes the program's resource section ${next.length} bytes, where it was ${section.vsize}, and it would then take ${room(next.length)} bytes in memory, where it took ${room(section.vsize)}. Every section after it would move, and this code moves none`);
  }
  const rawSize = align(next.length, program.fileAlignment);
  const moved = rawSize - section.rawSize;
  const before = Buffer.from(exe.subarray(0, section.raw));
  before.writeUInt32LE(next.length, section.header + 8);
  before.writeUInt32LE(rawSize, section.header + 16);
  before.writeUInt32LE(next.length, program.optional + 116 + 8 * 2);
  if (section.flags & INITIALISED) before.writeUInt32LE(program.initialised + moved, program.optional + 8);
  for (const s of program.sections) {
    if (s.raw > section.raw) before.writeUInt32LE(s.raw + moved, s.header + 20);
  }
  const body = Buffer.alloc(rawSize);
  next.copy(body);
  return Buffer.concat([before, body, exe.subarray(section.raw + section.rawSize)]);
}

// The program with the icon of Court Bundler.exe in place of its own: the frames of the icon file at
// the six sizes of EXE_FRAMES, and no other frame of it. ico is an icon file that tools/lib/icon.js
// wrote. This is the write of the portable build and of the pin. Refused as exeFrames and withFrames refuse.
const writeExeIcon = (exe, ico) => withFrames(exe, exeFrames(framesOf(ico)));

// The program with every frame of the icon file in place of its own icon's, in the file's order. The
// tests write a small icon of other sizes with it, and the build does not call it.
const writeWholeIcon = (exe, ico) => withFrames(exe, framesOf(ico));

module.exports = { ExeIconError, readExeIcon, writeExeIcon, writeWholeIcon };
