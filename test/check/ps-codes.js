'use strict';

// PostScript code that the tests of the port (ps-compile-count.test.js) and
// of the page cap's count of a function (decode-cap-functions.test.js) both
// read (build issue 139), so it is kept here once.

// The three shapes of code whose compile by pdf.js doubles with each
// operator. Two branches of an ifelse that each build the same tree of n
// nodes, each node naming the one before twice. The same two trees built one
// after the other and taken from each other. k ifs in a row that each leave
// the stack longer.
const twinIfelse = (n) => `{ dup 0 gt { ${'dup add '.repeat(n)}} { ${'dup add '.repeat(n)}} ifelse }`;
const twinSub = (n) => `{ dup ${'dup add '.repeat(n)}exch ${'dup add '.repeat(n)}sub }`;
const growIf = (k) => `{ ${'dup 0 gt{dup}if '.repeat(k)}}`;

// Blocks one inside another, depth deep by the braces of the code.
const braces = (depth) => `{ ${'true { '.repeat(depth - 1)}1 add${' } if'.repeat(depth - 1)} }`;
// Each if leaves the stack one longer and the pop takes it back, and the
// last operator fails, so pdf.js reads the rest of the block once for each
// if, each call inside the last, and then gives the compile up at the pops.
const grown = (ifs) => `{ ${'dup 0 gt{dup}if pop '.repeat(ifs)}pop pop }`;

// Two shapes of code whose compile to WebAssembly by pdf.js emits more
// nodes than the compile to a tree makes, each for a function of one input.
// A chain of k booleans that each name the one before twice, under one
// ifelse, for one output: pdf.js compiles both sides of a boolean and or or
// with no memory of a node it has compiled, so the nodes emitted double with
// each boolean. And k ifs that each roll 97 values that all differ, under a
// condition on m adds to the input, for 98 outputs: pdf.js makes a ternary
// for each value and compiles the condition again for each ternary.
const twiceNamed = (k) => `{ dup 0 gt ${'dup 2 index 1 gt or and '.repeat(k)}{1}{0}ifelse exch pop }`;
const ROLLED = 97;
const rolledUnder = (m, k) => `{ ${Array.from({ length: ROLLED }, (_, i) => i + 1).join(' ')} ${`${ROLLED} index ${'1 add '.repeat(m)}0 gt {${ROLLED} 1 roll} if `.repeat(k)}}`;

// Tint transforms of the shapes spot colours use, each with its inputs: a
// tint to the four inks of a process colour by a multiply for each, the same
// by index and roll, the complement to a grey, a spot colour made lighter
// through a curve of line pieces, a two-ink DeviceN mixed into CMYK with
// clamps, a duotone through exp, a tint held to a range by min and max
// spelled with ifelse, and a NChannel of four inks converted to RGB.
const TINT_TRANSFORMS = [
  ['a tint to CMYK by a multiply for each ink', 1, '{ dup 0.0 mul exch dup 0.72 mul exch dup 1.0 mul exch 0.06 mul }'],
  ['the same with the tint kept by index', 1, '{ 0 index 0.87 mul 1 index 0.61 mul 2 index 0.0 mul 3 index 0.38 mul 5 -1 roll pop }'],
  ['a tint to CMYK in whole numbers over 255', 1, '{ dup 255 mul round 255 div exch dup 181 mul round 255 div exch dup 0 mul exch 26 mul round 255 div }'],
  ['the complement to a grey', 1, '{ 1 exch sub }'],
  ['a tint to RGB by a complement for each', 1, '{ dup 0.2 mul 1 exch sub exch dup 0.8 mul 1 exch sub exch 0.9 mul 1 exch sub }'],
  ['a curve of three line pieces', 1, '{ dup 0.25 lt { 2 mul } { dup 0.75 lt { 0.5 mul 0.375 add } { 1 mul 0 add } ifelse } ifelse dup 0 lt { pop 0 } if dup 1 gt { pop 1 } if }'],
  ['two inks mixed into CMYK and clamped', 2, '{ 2 copy 0.3 mul exch 0.9 mul add dup 1 gt { pop 1 } if 3 1 roll 2 copy 0.6 mul exch 0.1 mul add dup 1 gt { pop 1 } if 3 1 roll 2 copy 0.0 mul exch 0.5 mul add dup 1 gt { pop 1 } if 3 1 roll 0.2 mul exch 0.4 mul add dup 1 gt { pop 1 } if }'],
  ['a duotone through exp', 1, '{ dup 1.8 exp 0.9 mul exch dup 0.6 exp 0.3 mul exch dup 2 exp exch 0.5 exp 0.1 mul }'],
  ['a tint held to a range, then to four inks', 1, '{ dup 0 lt { pop 0 } { dup 1 gt { pop 1 } if } ifelse dup 0.15 mul exch dup 1.0 mul exch dup 0.9 mul exch 0.05 mul }'],
  ['four inks to RGB', 4, '{ 3 index 1 index add dup 1 gt { pop 1 } if 1 exch sub 5 1 roll 2 index 1 index add dup 1 gt { pop 1 } if 1 exch sub 5 1 roll add dup 1 gt { pop 1 } if 1 exch sub 3 1 roll pop pop }'],
  ['a spot colour to Lab', 1, '{ dup 100 exch 46.3 mul sub exch dup 68.1 mul exch -52.4 mul 3 -1 roll 3 1 roll }'],
  ['all inks to a grey by weights', 4, '{ 0.11 mul exch 0.59 mul add exch 0.3 mul add add dup 1 gt { pop 1 } if 1 exch sub }'],
  ['a tint through sin', 1, '{ 360 mul sin 2 div 0.5 add dup dup dup }'],
  ['a comment before each line', 1, '{ % cyan\n dup 0.4 mul exch\r\n% magenta\r dup 0.1 mul exch % yellow\n dup 0.9 mul exch\n% black\n 0.0 mul }'],
];

module.exports = { twinIfelse, twinSub, growIf, braces, grown, twiceNamed, rolledUnder, ROLLED, TINT_TRANSFORMS };
