'use strict';

// A small 64-bit Windows program made by hand, for the tests of the icon the build writes into
// Court Bundler.exe (build issue 233): its headers, a .text section, a .rsrc section and a .reloc
// section after it. The .rsrc section is laid out as the linker laid out Electron's: the tables level
// by level, then the data entries, then each resource's bytes on a boundary of 8 in the order given.
// resourcesOf and iconOf read a program back, this one or a real one, with code of their own, so a
// case does not judge tools/lib/exe-icon.js by that module's own reader.

const { writeIco } = require('../../tools/lib/icon');

const align = (n, to) => Math.ceil(n / to) * to;
const FILE_ALIGNMENT = 512;
// Wider than Electron's 4096, so that an icon of a few frames more or less still fits the room the
// section has in memory, as the real icon does in Electron's.
const SECTION_ALIGNMENT = 0x10000;
const PE_AT = 0x80;
const OPTIONAL_AT = PE_AT + 24;
const TABLE_AT = OPTIONAL_AT + 240;
const TEXT_AT = 512;
const RSRC_AT = 1024;
const RSRC_VA = 2 * SECTION_ALIGNMENT;

// An icon file of one solid colour at each size given, as tools/lib/icon.js writes one.
function solidIcon(sizes, shade) {
  return writeIco(sizes.map((size) => ({ width: size, height: size, rgba: Buffer.alloc(size * size * 4, shade) })));
}

// The parts of an icon file: its frames' images, and the icon group a program holds for them, with
// the frames numbered from 1.
function partsOf(ico) {
  const count = ico.readUInt16LE(4);
  const group = Buffer.alloc(6 + 14 * count);
  ico.copy(group, 0, 0, 6);
  const frames = [];
  for (let i = 0; i < count; i += 1) {
    const at = 6 + 16 * i;
    ico.copy(group, 6 + 14 * i, at, at + 12);
    group.writeUInt16LE(i + 1, 6 + 14 * i + 12);
    frames.push(ico.subarray(ico.readUInt32LE(at + 12), ico.readUInt32LE(at + 12) + ico.readUInt32LE(at + 8)));
  }
  return { group, frames };
}

// The icon the synthetic program starts with, standing in for Electron's own: four frames, as Electron's has.
const OLD_ICON = solidIcon([16, 32, 48, 256], 0x40);

// The synthetic program's resources, each { type, name, lang, data }, in the order their bytes lie
// in the section, which is the order Electron's lie in: the version, the icon's frames, the icon
// group, a cursor and its group, and the manifest.
function resourcesFor(ico = OLD_ICON) {
  const { group, frames } = partsOf(ico);
  return [
    { type: 16, name: 1, lang: 1033, data: Buffer.from('synthetic version resource') },
    ...frames.map((data, i) => ({ type: 3, name: i + 1, lang: 1033, data })),
    { type: 14, name: 1, lang: 1033, data: group },
    { type: 1, name: 1, lang: 0, data: Buffer.alloc(308, 0x11) },
    { type: 12, name: 49580, lang: 0, data: Buffer.alloc(20, 0x12) },
    { type: 24, name: 1, lang: 1033, data: Buffer.from('<assembly>synthetic manifest</assembly>') },
  ];
}

// The bytes of a resource section holding the resources given, for a section that lies at va in memory.
function resourceSection(resources, va) {
  const byId = (a, b) => a.id - b.id;
  const types = [];
  for (const r of resources) {
    let type = types.find((t) => t.id === r.type);
    if (!type) types.push((type = { id: r.type, names: [] }));
    let name = type.names.find((n) => n.id === r.name);
    if (!name) type.names.push((name = { id: r.name, langs: [] }));
    name.langs.push({ id: r.lang, resource: r });
  }
  types.sort(byId);
  for (const type of types) {
    type.names.sort(byId);
    for (const name of type.names) name.langs.sort(byId);
  }
  const names = types.flatMap((t) => t.names);
  const langs = names.flatMap((n) => n.langs);
  let at = 16 + 8 * types.length;
  for (const type of types) {
    type.at = at;
    at += 16 + 8 * type.names.length;
  }
  for (const name of names) {
    name.at = at;
    at += 16 + 8 * name.langs.length;
  }
  for (const lang of langs) {
    lang.at = at;
    at += 16;
  }
  const placed = new Map();
  for (const r of resources) {
    at = align(at, 8);
    placed.set(r, at);
    at += r.data.length;
  }
  const out = Buffer.alloc(align(at, 8));
  const table = (where, entries) => {
    out.writeUInt16LE(entries.length, where + 14);
    entries.forEach(([id, to], i) => {
      out.writeUInt32LE(id, where + 16 + 8 * i);
      out.writeUInt32LE(to, where + 20 + 8 * i);
    });
  };
  const sub = (where) => (0x80000000 + where) >>> 0;
  table(0, types.map((t) => [t.id, sub(t.at)]));
  for (const type of types) table(type.at, type.names.map((n) => [n.id, sub(n.at)]));
  for (const name of names) table(name.at, name.langs.map((l) => [l.id, l.at]));
  for (const { at: entry, resource } of langs) {
    out.writeUInt32LE(va + placed.get(resource), entry);
    out.writeUInt32LE(resource.data.length, entry + 4);
    out.writeUInt32LE(resource.codepage || 0, entry + 8);
    resource.data.copy(out, placed.get(resource));
  }
  return out;
}

// The synthetic program. resources: what its .rsrc section holds, or section: that section's bytes
// as they are. change(exe, at) may then alter the bytes, at naming where each part lies.
function makeExe({ resources = resourcesFor(), section, change } = {}) {
  const rsrc = section || resourceSection(resources, RSRC_VA);
  const rsrcRaw = align(rsrc.length, FILE_ALIGNMENT);
  const relocAt = RSRC_AT + rsrcRaw;
  const relocVa = RSRC_VA + align(rsrc.length, SECTION_ALIGNMENT);
  const exe = Buffer.alloc(relocAt + FILE_ALIGNMENT);
  exe.write('MZ', 0, 'latin1');
  exe.writeUInt32LE(PE_AT, 0x3c);
  exe.write('PE\0\0', PE_AT, 'latin1');
  exe.writeUInt16LE(0x8664, PE_AT + 4);
  exe.writeUInt16LE(3, PE_AT + 6);
  exe.writeUInt16LE(240, PE_AT + 20);
  exe.writeUInt16LE(0x22, PE_AT + 22);
  const opt = OPTIONAL_AT;
  exe.writeUInt16LE(0x20b, opt);
  exe.writeUInt32LE(rsrcRaw + FILE_ALIGNMENT, opt + 8);
  exe.writeUInt32LE(SECTION_ALIGNMENT, opt + 16);
  exe.writeBigUInt64LE(0x140000000n, opt + 24);
  exe.writeUInt32LE(SECTION_ALIGNMENT, opt + 32);
  exe.writeUInt32LE(FILE_ALIGNMENT, opt + 36);
  exe.writeUInt32LE(relocVa + SECTION_ALIGNMENT, opt + 56);
  exe.writeUInt32LE(TEXT_AT, opt + 60);
  exe.writeUInt16LE(2, opt + 68);
  exe.writeUInt32LE(16, opt + 108);
  const directory = (i, rva, size) => {
    exe.writeUInt32LE(rva, opt + 112 + 8 * i);
    exe.writeUInt32LE(size, opt + 116 + 8 * i);
  };
  directory(2, RSRC_VA, rsrc.length);
  directory(5, relocVa, 300);
  // One entry of debug data, whose bytes lie in .text, before the resource section, as Electron's lie in .rdata.
  directory(6, SECTION_ALIGNMENT, 28);
  const sectionHeader = (i, name, vsize, va, rawSize, raw, flags) => {
    const at = TABLE_AT + 40 * i;
    exe.write(name, at, 'latin1');
    exe.writeUInt32LE(vsize, at + 8);
    exe.writeUInt32LE(va, at + 12);
    exe.writeUInt32LE(rawSize, at + 16);
    exe.writeUInt32LE(raw, at + 20);
    exe.writeUInt32LE(flags, at + 36);
  };
  sectionHeader(0, '.text', FILE_ALIGNMENT, SECTION_ALIGNMENT, FILE_ALIGNMENT, TEXT_AT, 0x60000020);
  sectionHeader(1, '.rsrc', rsrc.length, RSRC_VA, rsrcRaw, RSRC_AT, 0x40000040);
  sectionHeader(2, '.reloc', 300, relocVa, FILE_ALIGNMENT, relocAt, 0x42000040);
  for (let i = 0; i < FILE_ALIGNMENT; i += 1) {
    exe[TEXT_AT + i] = (i * 7 + 3) & 0xff;
    exe[relocAt + i] = (i * 13 + 5) & 0xff;
  }
  exe.fill(0, TEXT_AT, TEXT_AT + 28);
  exe.writeUInt32LE(2, TEXT_AT + 12);
  exe.writeUInt32LE(16, TEXT_AT + 16);
  exe.writeUInt32LE(SECTION_ALIGNMENT + 64, TEXT_AT + 20);
  exe.writeUInt32LE(TEXT_AT + 64, TEXT_AT + 24);
  rsrc.copy(exe, RSRC_AT);
  const at = { pe: PE_AT, optional: opt, table: TABLE_AT, text: TEXT_AT, rsrc: RSRC_AT, rsrcVa: RSRC_VA, rsrcHeader: TABLE_AT + 40, reloc: relocAt, relocHeader: TABLE_AT + 80 };
  return (change && change(exe, at)) || exe;
}

// What a program's headers say: its sections, each { name, vsize, va, rawSize, raw }, and the few
// fields the icon write may touch.
function headersOf(exe) {
  const pe = exe.readUInt32LE(0x3c);
  const opt = pe + 24;
  const table = opt + exe.readUInt16LE(pe + 20);
  const sections = [];
  for (let i = 0; i < exe.readUInt16LE(pe + 6); i += 1) {
    const at = table + 40 * i;
    sections.push({ name: exe.toString('latin1', at, at + 8).replace(/\0+$/, ''), vsize: exe.readUInt32LE(at + 8), va: exe.readUInt32LE(at + 12), rawSize: exe.readUInt32LE(at + 16), raw: exe.readUInt32LE(at + 20) });
  }
  return { sections, initialised: exe.readUInt32LE(opt + 8), imageSize: exe.readUInt32LE(opt + 56), resources: { va: exe.readUInt32LE(opt + 128), size: exe.readUInt32LE(opt + 132) } };
}

// Every resource of a program, each { type, name, lang, data, at }, in the order of its tables. at
// is where the bytes lie in the resource section.
function resourcesOf(exe) {
  const { sections, resources } = headersOf(exe);
  const section = sections.find((s) => s.va === resources.va);
  const out = [];
  const walk = (table, ids) => {
    const where = section.raw + table;
    const count = exe.readUInt16LE(where + 12) + exe.readUInt16LE(where + 14);
    for (let i = 0; i < count; i += 1) {
      const id = exe.readUInt32LE(where + 16 + 8 * i);
      const to = exe.readUInt32LE(where + 20 + 8 * i);
      if (to >= 0x80000000) {
        walk(to - 0x80000000, [...ids, id]);
      } else {
        const at = exe.readUInt32LE(section.raw + to) - section.va;
        out.push({ type: ids[0], name: ids[1], lang: id, at, data: exe.subarray(section.raw + at, section.raw + at + exe.readUInt32LE(section.raw + to + 4)) });
      }
    }
  };
  walk(0, []);
  return out;
}

// The icon a program holds, as an icon file: its one icon group's list, and the frames the list names.
function iconOf(exe) {
  const all = resourcesOf(exe);
  const groups = all.filter((r) => r.type === 14);
  if (groups.length !== 1) throw new Error(`the program holds ${groups.length} icon groups`);
  const group = groups[0].data;
  const count = group.readUInt16LE(4);
  const head = Buffer.alloc(6 + 16 * count);
  group.copy(head, 0, 0, 6);
  const images = [];
  let offset = head.length;
  for (let i = 0; i < count; i += 1) {
    const entry = 6 + 14 * i;
    group.copy(head, 6 + 16 * i, entry, entry + 12);
    head.writeUInt32LE(offset, 6 + 16 * i + 12);
    const frame = all.filter((r) => r.type === 3 && r.name === group.readUInt16LE(entry + 12));
    if (frame.length !== 1) throw new Error(`the program holds ${frame.length} frames numbered ${group.readUInt16LE(entry + 12)}`);
    images.push(frame[0].data);
    offset += frame[0].data.length;
  }
  return Buffer.concat([head, ...images]);
}

// A frame of an icon file as a 32-bit bitmap of one solid colour, width by height px, laid out as
// tools/lib/icon.js lays out a square one. It is for a frame that module does not write, one that
// is not square.
function solidBitmap(width, height, shade) {
  const maskRow = Math.ceil(width / 32) * 4;
  const out = Buffer.alloc(40 + width * height * 4 + maskRow * height);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(width, 4);
  out.writeInt32LE(height * 2, 8);
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  out.writeUInt32LE(width * height * 4 + maskRow * height, 20);
  out.fill(shade, 40, 40 + width * height * 4);
  return out;
}

// An icon file of the frames given, each { width, height, image }, with the list tools/lib/icon.js
// writes for them.
function icoOf(frames) {
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach(({ width, height, image }, i) => {
    const at = 6 + 16 * i;
    head[at] = width % 256;
    head[at + 1] = height % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(image.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([head, ...frames.map((frame) => frame.image)]);
}

// The sizes, in px, of the frames Court Bundler.exe carries (build issue 233, ruling 9).
const EXE_SIZES = [16, 24, 32, 48, 64, 256];

// The icon file Court Bundler.exe carries for the icon file given: a file of the six frames the file
// lists as squares of the sizes of EXE_SIZES, in that order, each with the bytes it has in the file
// given. It is put together by this helper's own code, so a case does not judge the frames
// tools/lib/exe-icon.js chooses by that module's own choice. A file that lists no such frame of one
// of the sizes throws.
function exeIconOf(ico) {
  const { frames } = partsOf(ico);
  const head = Buffer.alloc(6 + 16 * EXE_SIZES.length);
  ico.copy(head, 0, 0, 4);
  head.writeUInt16LE(EXE_SIZES.length, 4);
  let offset = head.length;
  const images = EXE_SIZES.map((size, i) => {
    const from = frames.findIndex((_, j) => (ico[6 + 16 * j] || 256) === size && (ico[7 + 16 * j] || 256) === size);
    if (from < 0) throw new Error(`the icon file holds no frame of ${size} px`);
    ico.copy(head, 6 + 16 * i, 6 + 16 * from, 6 + 16 * from + 12);
    head.writeUInt32LE(offset, 6 + 16 * i + 12);
    offset += frames[from].length;
    return frames[from];
  });
  return Buffer.concat([head, ...images]);
}

module.exports = { OLD_ICON, FILE_ALIGNMENT, SECTION_ALIGNMENT, EXE_SIZES, solidIcon, solidBitmap, icoOf, partsOf, resourcesFor, resourceSection, makeExe, headersOf, resourcesOf, iconOf, exeIconOf };
