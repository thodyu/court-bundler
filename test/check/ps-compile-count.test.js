'use strict';

// The port that counts pdf.js's compile of a PostScript function's code
// (build issue 139), held against pdf.js's own modules. The test takes the PostScript
// lexer, parser and compiler to WebAssembly of pdfjs-dist as they are built,
// adds a counter at each of the places the port counts, and runs both on the
// same code.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { compileCount } = require('../../engine/check/ps-compile-count');
const { twinIfelse, twinSub, growIf, braces, grown, twiceNamed, rolledUnder, ROLLED, TINT_TRANSFORMS } = require('./ps-codes');

// What stops the counting copy of pdf.js: more nodes made than a test gives
// it, so a code pdf.js's parser never ends on can be run.
class TooManyNodes extends Error {}
// The most nodes it makes where a test gives no figure, far more than any
// code of these tests that ends makes.
const MOST_MADE = 2 ** 23;

// pdf.js's own lexer, parser, compile to a tree and compiler to WebAssembly,
// with six counters added and nothing else changed: the modules lexer.js,
// ast.js and wasm_compiler.js of pdf.worker.mjs, cut out by the markers of
// its build. Each text a counter is added at must be there exactly once. A
// visit of #markShared is counted at each call of its visit. A node the
// compiler to WebAssembly emits is counted where pdf.js begins to compile
// it: at each call of _compileNode, and in _compileNodeAsBoolI32 where that
// compiles the node itself, a comparison, a boolean and, or or xor, and a
// boolean not.
function countingCopy() {
  const built = fs.readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');
  const cut = (first, next) => {
    const from = built.indexOf(`;// ./src/core/${first}`);
    const to = built.indexOf(`;// ./src/core/${next}`);
    assert.ok(from > 0 && to > from, `the markers of ${first} and ${next}`);
    return built.slice(from, to);
  };
  let source = cut('postscript/lexer.js', 'postscript/js_evaluator.js') + cut('postscript/wasm_compiler.js', 'image_utils.js');
  const add = (at, counter) => {
    assert.equal(source.split(at).length, 2, `one place reads: ${at}`);
    source = source.replace(at, () => `${at}${counter}`);
  };
  add('function _nodesEqual(a, b) {\n', 'COUNT.compared++;\n');
  add('class PsNode {\n  constructor(type) {\n', 'if (++COUNT.made > COUNT.mostMade) throw new TooManyNodes();\n');
  add('      const instr = instructions[idx];\n', 'COUNT.read++;\n');
  add('    const cr = this.data.indexOf("\\r", this.pos);\n', 'COUNT.searched += (lf < 0 ? this.len : lf) - this.pos + ((cr < 0 ? this.len : cr) - this.pos);\n');
  add('    const visit = node => {\n', 'COUNT.visited++;\n');
  add('  _compileNode(node) {\n', 'COUNT.emitted++;\n');
  add('      if (wasmOp !== undefined) {\n', 'COUNT.emitted++;\n');
  add('      if (node.valueType === PS_VALUE_TYPE.boolean && (node.op === TOKEN.and || node.op === TOKEN.or || node.op === TOKEN.xor)) {\n', 'COUNT.emitted++;\n');
  add('    if (node.type === PS_NODE.unary && node.op === TOKEN.not && node.valueType === PS_VALUE_TYPE.boolean) {\n', 'COUNT.emitted++;\n');
  source += '\n;globalThis.API = { parsePostScriptFunction, PSStackToTree, PsWasmCompiler };';
  const COUNT = { read: 0, compared: 0, made: 0, searched: 0, visited: 0, emitted: 0, mostMade: Infinity };
  class FormatError extends Error {}
  const stringToBytes = (text) => Uint8Array.from(text, (ch) => ch.charCodeAt(0));
  const context = vm.createContext({ COUNT, FormatError, TooManyNodes, stringToBytes, warn: () => {} });
  vm.runInContext(source, context, { filename: 'postscript-of-pdf.worker.mjs' });
  // The five counts of one run of the lexer, the parser and the compile to
  // a tree over code for a function of inputs inputs, and how it ended:
  // with the stack, with none (pdf.js gives the compile up), with a
  // FormatError of the parser, or past mostMade nodes. Where it ended with
  // the stack, also the nodes that pdf.js's compile to WebAssembly of the
  // same code then emits for a function of outputs outputs, and whether
  // that compile gave a module.
  return (code, inputs = 1, mostMade = MOST_MADE, outputs = 1) => {
    Object.assign(COUNT, { read: 0, compared: 0, made: 0, searched: 0, visited: 0, emitted: 0, mostMade });
    let ended;
    try {
      const program = context.API.parsePostScriptFunction(code);
      ended = new context.API.PSStackToTree().evaluate(program, inputs) ? 'a stack' : 'none';
    } catch (error) {
      if (error instanceof FormatError) ended = 'a FormatError';
      else if (error instanceof TooManyNodes) ended = 'too many nodes';
      else throw error;
    }
    const { read, compared, made, searched, visited } = COUNT;
    let compiled = false;
    if (ended === 'a stack') {
      COUNT.made = 0;
      compiled = Boolean(new context.API.PsWasmCompiler(Array(2 * inputs).fill(0), Array(2 * outputs).fill(0)).compile(context.API.parsePostScriptFunction(code)));
    }
    return { read, compared, made, searched, visited, emitted: COUNT.emitted, ended, compiled };
  };
}
const pdfjs = countingCopy();

// Charges of one each, so the steps are the five step counts added up and
// the bytes the nodes made and the nodes emitted, and no most.
const ONES = { instruction: 1, compare: 1, node: 1, searchedAStep: 1, visit: 1, emitSteps: 1, emitBytes: 1 };
const FREE = { charges: ONES, most: { steps: Infinity, bytes: Infinity }, nested: 256 };
const counts = ({ read, compared, made, searched, visited, emitted }) => ({ read, compared, made, searched, visited, emitted });

// Asserts that the port's six counts of code are pdf.js's own, for a
// function of inputs inputs and outputs outputs.
function sameCounts(code, inputs = 1, what = code, outputs = 1) {
  const own = pdfjs(code, inputs, MOST_MADE, outputs);
  const port = compileCount(code, inputs, outputs, FREE);
  assert.deepEqual(counts(port), counts(own), `${what.slice(0, 120)} (${code.length} bytes, ${inputs} inputs, ${outputs} outputs, pdf.js ended with ${own.ended})`);
  assert.equal(port.over, false, what.slice(0, 120));
  assert.equal(port.deep, false, what.slice(0, 120));
  return own;
}

// Ifs one inside another, depth deep, over one value, repeated.
const nestedIfs = (depth, times, inner = 'neg') => `{ ${`${'dup 0 gt{'.repeat(depth)}${inner}${'}if'.repeat(depth)} `.repeat(times)}}`;

test("build issue 139: the port's count of the nodes pdf.js's compile to WebAssembly emits is that of pdf.js's own compiler on a chain of booleans that each name the one before twice, where it doubles with each boolean, and on ifs that roll many values under one condition, where the condition's adds are emitted again for each value", () => {
  for (const k of [1, 2, 6, 10, 12]) {
    const own = sameCounts(twiceNamed(k));
    assert.equal(own.compiled, true, `${k} booleans`);
    // Both sides of each and and of each or are compiled with no memory of
    // the boolean before, so the nodes emitted double with each boolean,
    // where the nodes made grow by a few.
    assert.ok(own.emitted >= 2 ** k, `${k} booleans: ${own.emitted} emitted`);
    assert.ok(own.made < 20 * (k + 1), `${k} booleans: ${own.made} made`);
  }
  for (const [m, k] of [[1, 1], [20, 3], [100, 3], [40, 8]]) {
    const own = sameCounts(rolledUnder(m, k), 1, `${k} ifs under ${m} adds`, ROLLED + 1);
    assert.equal(own.compiled, true, `${k} ifs under ${m} adds`);
    // Each if makes a ternary for each value it rolls, and the m adds of
    // its condition are emitted for each of those, where they are made once.
    assert.ok(own.emitted >= ROLLED * m * k, `${k} ifs under ${m} adds: ${own.emitted} emitted`);
    assert.ok(own.made < 4 * (ROLLED + m) * (k + 1), `${k} ifs under ${m} adds: ${own.made} made`);
  }
  // With fewer outputs pdf.js compiles fewer of the values the code leaves,
  // from the bottom of its stack, and with more than it leaves none.
  for (const outputs of [0, 1, 2, 50, ROLLED + 2]) sameCounts(rolledUnder(20, 3), 1, `${outputs} outputs`, outputs);
  assert.equal(sameCounts(rolledUnder(20, 3), 1, 'no output', 0).emitted, 0);
  assert.equal(sameCounts(rolledUnder(20, 3), 1, 'more outputs than values', ROLLED + 2).emitted, 0);
});

test("build issue 139: the port's counts are pdf.js's own on each of the three shapes whose compile doubles with each operator, on ifs one inside another, and with a second output that makes pdf.js compile again", () => {
  for (const n of [1, 2, 6, 12, 16]) {
    const own = sameCounts(twinIfelse(n));
    // The compare of the two trees goes down both with no memory, so it
    // doubles with each node of a tree.
    assert.ok(own.compared >= 2 ** (n + 1), `two equal trees of ${n} under an ifelse: ${own.compared}`);
    sameCounts(twinSub(n));
  }
  for (const k of [1, 2, 6, 10, 12]) {
    const own = sameCounts(growIf(k));
    // The rest of the block is read twice for each if.
    assert.ok(own.read > 2 ** k, `${k} ifs that each leave the stack longer`);
    assert.ok(own.made > 2 ** k, `${k} ifs that each leave the stack longer`);
  }
  for (const [depth, times] of [[1, 40], [2, 40], [2, 400], [3, 100], [4, 100], [8, 20]]) {
    sameCounts(nestedIfs(depth, times));
    sameCounts(nestedIfs(depth, times, 'ln'));
  }
  // With an end that leaves no value, pdf.js gets a stack too short for the
  // outputs and compiles again. One run of the compile counts the same.
  for (const code of [twinIfelse(8), twinSub(8), growIf(6), nestedIfs(2, 40)]) assert.equal(sameCounts(`${code.slice(0, -1)}pop pop pop pop pop pop pop }`).ended, 'none');
});

test("build issue 139: the port's counts are pdf.js's own on tint transforms of the shapes spot colours use, for one output, three and four. Each compiles to a stack and, for one output, to a module of WebAssembly, and the nodes visited and the nodes emitted for it are each fewer than the nodes made", () => {
  for (const [what, inputs, code] of TINT_TRANSFORMS) {
    for (const outputs of [1, 3, 4]) {
      const own = sameCounts(code, inputs, what, outputs);
      assert.equal(own.ended, 'a stack', what);
      assert.ok(own.visited > 0 && own.visited < own.made, `${what}: ${own.visited} visited, ${own.made} made`);
      assert.ok(own.emitted < own.made, `${what}: ${own.emitted} emitted, ${own.made} made`);
      if (outputs > 1) continue;
      assert.equal(own.compiled, true, what);
      assert.ok(own.emitted > 0, what);
    }
  }
});

// One code for each operator, each shape of constant the compile folds, each
// way the compile gives up, and each way the lexer and the parser read a
// byte.
const EACH_PATH = [
  // Every operator over values of the function, and over constants.
  ...['add', 'sub', 'mul', 'div', 'idiv', 'mod', 'exp', 'atan', 'eq', 'ne', 'gt', 'ge', 'lt', 'le', 'and', 'or', 'xor', 'bitshift'].flatMap((op) => [
    `{ 2 copy ${op} }`,
    `{ dup ${op} }`,
    `{ 3 ${op} }`,
    `{ 3 exch ${op} }`,
    `{ 7 2 ${op} }`,
    `{ 7 0 ${op} }`,
    `{ 0 exch ${op} }`,
    `{ 0 ${op} }`,
    `{ 1 ${op} }`,
    `{ 1 exch ${op} }`,
    `{ -1 ${op} }`,
    `{ -1 exch ${op} }`,
    `{ true ${op} }`,
    `{ false ${op} }`,
    `{ true exch ${op} }`,
    `{ false exch ${op} }`,
    `{ true false ${op} }`,
    `{ true true ${op} }`,
    `{ dup 0 gt exch 1 lt ${op} }`,
    `{ dup 0 gt dup ${op} }`,
  ]),
  ...['abs', 'neg', 'ceiling', 'floor', 'round', 'truncate', 'not', 'sqrt', 'sin', 'cos', 'ln', 'log', 'cvi', 'cvr'].flatMap((op) => [`{ ${op} }`, `{ ${op} ${op} }`, `{ 2.5 ${op} }`, `{ -2.5 ${op} }`, `{ 0 ${op} }`, `{ true ${op} }`, `{ neg ${op} }`, `{ 1 sub ${op} }`, `{ 0 gt ${op} }`, `{ 0 gt not ${op} }`]),
  // The powers pdf.js rewrites.
  ...[0, 1, -1, 0.5, 0.25, 2, 3, 4, 5].map((p) => `{ ${p} exp }`),
  '{ 2 div }',
  '{ 0 div }',
  '{ 2 exch div }',
  '{ 1 sub neg }',
  '{ 0 exch sub }',
  '{ 0 exch sub neg }',
  '{ neg abs }',
  '{ neg neg }',
  '{ 0 gt not not }',
  '{ 1e300 1e300 mul }',
  '{ -1 sqrt }',
  '{ 0 ln }',
  '{ 0 log }',
  '{ 1e300 2 exp }',
  // min and max, which pdf.js makes of an ifelse on a comparison, and the
  // clamp it then folds.
  ...['gt', 'ge', 'lt', 'le'].flatMap((cmp) => [`{ dup 1 ${cmp} { pop 1 } if }`, `{ dup 1 ${cmp} { } { pop 1 } ifelse }`, `{ 2 copy ${cmp} { exch } if pop }`, `{ 2 copy ${cmp} { pop } { exch pop } ifelse }`, `{ dup 0 ${cmp} { pop 0 } if dup 1 ${cmp} { pop 1 } if }`]),
  '{ dup 0 lt { pop 0 } if dup 1 gt { pop 1 } if dup 0 lt { pop 0 } if }',
  '{ dup 1 gt { pop 1 } if dup 2 gt { pop 2 } if }',
  '{ dup 1 lt { pop 1 } if dup 0 lt { pop 0 } if }',
  // An if and an ifelse on a constant, on a boolean both ways, and with
  // branches that leave stacks of two lengths.
  '{ true { 1 add } if }',
  '{ false { 1 add } if }',
  '{ true { dup } if }',
  '{ false { dup } if }',
  '{ 1 { 2 } { 3 } ifelse }',
  '{ 0 { 2 } { 3 } ifelse }',
  '{ 0 gt { true } { false } ifelse }',
  '{ 0 gt { false } { true } ifelse }',
  '{ dup 0 gt { 1 2 } { 3 } ifelse }',
  '{ dup 0 gt { 3 } { 1 2 } ifelse }',
  '{ dup 0 gt { dup dup } if 5 }',
  '{ dup 0 gt { dup } if pop dup 0 lt { dup } if pop }',
  '{ dup 0 gt { dup } if dup 0 lt { pop pop pop pop } if }',
  '{ dup 0 gt { pop } if }',
  '{ dup 0 gt { pop pop } if }',
  '{ { 1 } if }',
  '{ { 1 } { 2 } ifelse }',
  '{ dup 0 gt { dup 1 gt { 2 } { 3 } ifelse } { 4 } ifelse }',
  '{ dup 0 gt { { } if } if }',
  // The stack operators, within the stack and past it.
  '{ dup }',
  '{ exch }',
  '{ pop }',
  '{ pop pop }',
  '{ 1 exch }',
  '{ 1 2 3 3 copy }',
  '{ 0 copy }',
  '{ 5 copy }',
  '{ -1 copy }',
  '{ dup copy }',
  '{ true copy }',
  '{ 1.9 copy }',
  '{ 1 2 3 0 index }',
  '{ 1 2 3 2 index }',
  '{ 1 2 3 3 index }',
  '{ 3 index }',
  '{ -1 index }',
  '{ dup index }',
  '{ 1 2 3 3 1 roll }',
  '{ 1 2 3 3 -1 roll }',
  '{ 1 2 3 3 7 roll }',
  '{ 1 2 3 3 0 roll }',
  '{ 1 2 3 0 1 roll }',
  '{ 1 2 3 9 1 roll }',
  '{ 1 2 3 -1 1 roll }',
  '{ 1 2 3 dup 1 roll }',
  '{ 1 2 3 3 dup roll }',
  '{ roll }',
  '{ 1 roll }',
  `{ ${'dup '.repeat(99)}}`,
  `{ ${'dup '.repeat(100)}}`,
  `{ ${'1 '.repeat(100)}}`,
  `{ ${'true '.repeat(100)}}`,
  `{ ${'false '.repeat(100)}}`,
  `{ ${'dup '.repeat(60)} 50 copy }`,
  `{ ${'dup '.repeat(98)} 99 1 roll 50 copy }`,
  // Numbers as the lexer's pattern takes them, and what follows each.
  '{ 1 2. .5 +3 -4 5e2 6E-1 7.5e+1 -.5e1 0010 1.2.3 1e 1e+1 3-4 5+6 1..2 }',
  '{ 12abc 3dup 4e5e6 0x10 1_000 }',
  // Words that are no operator read as the number 0, min, max, eof and the
  // names of the braces among them, and so do bytes that start no token.
  '{ min max eof lbrace rbrace number foo dupdup Dup ADD }',
  '{ dup [ ] ( ) < > / \\ # $ & * , : ; = ? @ ^ _ ` | ~ " \' ! }',
  `{ dup é ÿ \u0080 µ }`,
  '{\tdup\u0000add\fmul\r\nsub\rneg }',
  // Comments: to a line feed, to a carriage return, to the end, one after
  // another, and with a brace inside.
  '{ dup % one\n add }',
  '{ dup % one\r add }',
  '{ dup % one\r\n add % two\n\r mul }',
  '{ dup % to the end',
  '{ dup %\n%\n%\r%\r\n% } if\n add }',
  '%\n{ dup }',
  '{ dup } % after',
  // What the parser throws on, and what it lets by.
  '',
  ' ',
  'dup',
  '}',
  '{',
  '{ dup',
  '{ dup } dup',
  '{ dup } }',
  '{ dup } {',
  '{ } }',
  '{ { dup } }',
  '{ { dup } dup }',
  '{ { dup } { add } }',
  '{ { dup } { add } if }',
  '{ { dup } { add } dup }',
  '{ { dup } { add }',
  '{ { dup }',
  '{ { dup',
  '{ if }',
  '{ ifelse }',
  '{ dup if }',
  '{ } if',
  '{ dup 0 gt { 1 } if',
  '{ dup 0 gt { 1 } { 2 } ifelse',
  '{ dup 0 gt { 1 } { 2 } ifelse } ifelse',
  // A number the lexer does not move on from, where the parser throws on it
  // or stops before it and so ends.
  '+',
  '.',
  '1e999',
  '{ dup } +',
  '{ dup } 1e999',
  '{ { dup } + if }',
  '{ { dup } { add } . ifelse }',
  '{ { dup } 1e999 }',
  // Each way the compile to WebAssembly takes a condition: a comparison, a
  // boolean and, or and xor, a not of one, a number, a ternary, and one
  // boolean that is a value and the condition of two ternaries.
  '{ dup 0 gt { 2 } { 3 } ifelse }',
  ...['and', 'or', 'xor'].flatMap((op) => [`{ dup 0 gt exch 1 lt ${op} { 2 } { 3 } ifelse }`, `{ dup 0 gt exch 1 lt ${op} not { 2 } { 3 } ifelse }`, `{ dup dup 0 gt exch 1 lt ${op} exch 4 ${op} { 2 } { 3 } ifelse }`]),
  '{ dup { 2 } { 3 } ifelse }',
  '{ dup 3 and { 2 } { 3 } ifelse }',
  '{ dup 0 gt { dup 1 gt } { dup 2 gt } ifelse { 3 } { 4 } ifelse }',
  '{ dup 0 gt dup { 1 } { 2 } ifelse exch { 3 } { 4 } ifelse }',
  '{ dup 0 gt dup dup { 1 } { 2 } ifelse exch { 3 } { 4 } ifelse }',
  '{ dup 1 add 0 gt dup { 1 } { 2 } ifelse exch { 3 } { 4 } ifelse }',
  '{ dup 1 add dup 0 gt { 1 } { 2 } ifelse exch dup 0 lt { 3 } { 4 } ifelse exch }',
  // A boolean named twice where the compile takes it past its local though
  // no ternary is over it: by a boolean and that is itself an output, and
  // by a not that is an output beside it. And a boolean not that the next
  // boolean names twice, under a ternary.
  '{ dup 0 gt dup 2 index 1 gt or and dup 2 index 1 gt or and exch pop }',
  '{ dup 0 gt exch 1 lt and dup not }',
  '{ dup 0 gt dup 2 index 1 gt or and not dup 2 index 1 gt or and not dup 2 index 1 gt or and { 2 } { 3 } ifelse exch pop }',
  // Each way it gives the compile up, after an output it has compiled: a
  // not of a value that is no number and no boolean, and a shift by a value
  // that is no whole constant.
  '{ dup 1 add exch dup 0 gt and not }',
  '{ dup 1 add exch dup bitshift }',
  '{ dup 1 add exch 1.5 bitshift }',
  '{ dup 1 add exch -2 bitshift 2 bitshift 0 bitshift }',
  // What it compiles one operand of, and both.
  '{ dup 1 add 0 mod }',
  '{ dup 1 add 3 mod }',
  '{ dup 1 add dup 2 mul mod }',
  '{ dup 1 add dup mul dup 1 sub exch atan }',
];

test("build issue 139: the port's counts are pdf.js's own for each operator, each constant the compile folds, each way it gives the compile up, each way the lexer and the parser read a byte and each way the compile to WebAssembly takes a node or gives up, with no input, one, two and four and with one output, two and three", () => {
  const ended = new Set();
  let gaveUp = 0;
  for (const code of EACH_PATH) {
    for (const inputs of [0, 1, 2, 4]) {
      for (const outputs of [1, 2, 3]) {
        const own = sameCounts(code, inputs, code, outputs);
        ended.add(own.ended);
        // The compile to WebAssembly gave up at a node, after it had begun.
        if (own.emitted > 0 && !own.compiled) gaveUp++;
      }
    }
  }
  assert.deepEqual([...ended].sort(), ['a FormatError', 'a stack', 'none']);
  assert.ok(gaveUp >= 10, `${gaveUp} compiles to WebAssembly gave up at a node`);
  // A function of more inputs than the stack holds is not compiled, and one
  // of as many as it holds is.
  assert.equal(sameCounts('{ pop }', 100).made, 103);
  assert.equal(sameCounts('{ pop }', 101).made, 3);
});

// A generator of numbers from a seed, the same on every run (mulberry32).
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test("build issue 139: the port's counts are pdf.js's own on 4,000 codes made by chance from the lexer's words, numbers, braces and comments, each for a function of up to three inputs and up to four outputs", () => {
  const random = seeded(139);
  const pick = (from) => from[Math.floor(random() * from.length)];
  const WORDS = ['true', 'false', 'add', 'sub', 'mul', 'div', 'idiv', 'mod', 'exp', 'eq', 'ne', 'gt', 'ge', 'lt', 'le', 'and', 'or', 'xor', 'bitshift', 'abs', 'neg', 'ceiling', 'floor', 'round', 'truncate', 'not', 'sqrt', 'sin', 'cos', 'ln', 'log', 'atan', 'cvi', 'cvr', 'dup', 'exch', 'pop', 'copy', 'index', 'roll', 'min', 'max', 'foo'];
  const NUMBERS = ['0', '1', '2', '3', '-1', '0.5', '0.25', '4', '1e2', '-0', '.5', '2.', '360', '1e308', '0.1', '100'];
  const STACK = ['dup', 'dup', 'dup', 'exch', 'pop', '2 copy', '1 index', '2 index', '3 1 roll', '3 -1 roll'];
  // A block of at most length tokens, its ifs at most depth deep. Most
  // tokens keep the stack or grow it, so the compile goes on.
  const block = (length, depth) => {
    const tokens = [];
    for (let i = 0; i < length; i++) {
      const r = random();
      if (r < 0.3) tokens.push(pick(STACK));
      else if (r < 0.5) tokens.push(pick(NUMBERS));
      else if (r < 0.85) tokens.push(pick(WORDS));
      else if (r < 0.9) tokens.push(pick(['% a comment\n', '%\r', '%%\r\n', '}', '{', 'if', 'ifelse']));
      else if (depth > 0) {
        const cond = pick(['', 'dup 0 gt ', 'dup 1 lt ', '2 copy ge ', 'true ', '0 ']);
        tokens.push(random() < 0.5 ? `${cond}{ ${block(Math.floor(length / 2), depth - 1)} } if` : `${cond}{ ${block(Math.floor(length / 2), depth - 1)} } { ${block(Math.floor(length / 2), depth - 1)} } ifelse`);
      }
    }
    return tokens.join(pick([' ', ' ', '\n', '\t']));
  };
  const ended = { 'a stack': 0, none: 0, 'a FormatError': 0 };
  const wasm = { 'a module': 0, 'no module after a node': 0 };
  for (let i = 0; i < 4000; i++) {
    const code = `{ ${'dup '.repeat(Math.floor(random() * 4))}${block(4 + Math.floor(random() * 24), 3)} }`;
    const own = sameCounts(code, Math.floor(random() * 4), `code ${i}: ${code}`, Math.floor(random() * 5));
    ended[own.ended]++;
    if (own.compiled && own.emitted > 0) wasm['a module']++;
    if (!own.compiled && own.emitted > 0) wasm['no module after a node']++;
  }
  // Each end is met often, so each is held, and so is a compile to
  // WebAssembly that emits nodes, to a module or until it gives up.
  for (const [how, times] of Object.entries(ended)) assert.ok(times >= 200, `${times} codes ended with ${how}`);
  assert.ok(wasm['a module'] >= 200, `${wasm['a module']} compiles to WebAssembly gave a module`);
  assert.ok(wasm['no module after a node'] >= 5, `${wasm['no module after a node']} compiles to WebAssembly gave up after a node`);
});

test('build issue 139: a number that pdf.js\'s lexer does not move on from, inside the braces, ends the port as past any most with steps that are no number of steps, where pdf.js\'s own parser is still adding numbers after 100,000 of them', () => {
  for (const code of ['{ + }', '{ - }', '{ . }', '{ 1e999 }', '{ -1e999 }', '{ dup +}', '{ 1e+ }', '{ dup 0 gt { +. } if }', '{ 1 2 add -', '{ dup 0 gt { 1 } { . } ifelse }']) {
    const own = pdfjs(code, 1, 100000);
    assert.equal(own.ended, 'too many nodes', code);
    // A most is given, so a port that went on as pdf.js does would stop
    // there with a number of steps.
    const port = compileCount(code, 1, 1, { ...FREE, most: { steps: 2 ** 20, bytes: 2 ** 20 } });
    assert.equal(port.over, true, code);
    assert.equal(port.steps, Infinity, code);
    assert.equal(port.deep, false, code);
    // The port counts no node past the number it ends at.
    assert.ok(port.made < 20, code);
  }
});

test('build issue 139: the port stops just past the most steps and just past the most bytes it is given, and charges each count by the charge given: a step count in steps, the searched bytes by how many a step pays for, rounded up, each node made in bytes, and each node emitted in steps and in bytes', () => {
  const charges = { instruction: 7, compare: 11, node: 13, searchedAStep: 4, visit: 3, emitSteps: 5, emitBytes: 17 };
  // The code leaves two values for a function of one output, so pdf.js
  // visits more nodes than it emits.
  const code = `{ % one\n %\n ${'dup 0 gt{neg}if '.repeat(20)}dup 1 add }`;
  const whole = compileCount(code, 1, 1, { ...FREE, charges });
  assert.deepEqual(counts(whole), counts(pdfjs(code)));
  assert.ok(whole.read > 0 && whole.compared > 0 && whole.made > 0 && whole.searched % 4 !== 0 && whole.visited > 0 && whole.emitted > 0);
  // Each count is another number, so no two charges can change places.
  assert.equal(new Set(Object.values(counts(whole))).size, 6);
  const exact = whole.read * 7 + whole.compared * 11 + whole.searched / 4 + whole.visited * 3 + whole.emitted * 5;
  assert.equal(whole.steps, Math.ceil(exact));
  assert.equal(whole.bytes, whole.made * 13 + whole.emitted * 17);
  assert.equal(whole.over, false);
  // At exactly what it takes it is not stopped, and at one less it is.
  assert.equal(compileCount(code, 1, 1, { ...FREE, charges, most: { steps: exact, bytes: whole.bytes } }).over, false);
  const shortOfSteps = compileCount(code, 1, 1, { ...FREE, charges, most: { steps: exact - 1, bytes: whole.bytes } });
  assert.equal(shortOfSteps.over, true);
  assert.ok(shortOfSteps.steps > exact - 1 && shortOfSteps.steps <= Math.ceil(exact));
  const shortOfBytes = compileCount(code, 1, 1, { ...FREE, charges, most: { steps: exact, bytes: whole.bytes - 1 } });
  assert.equal(shortOfBytes.over, true);
  assert.equal(shortOfBytes.bytes, whole.bytes);
  // Each kind of count stops it by itself: the compares of two equal trees,
  // the instructions and the nodes of ifs that leave the stack longer, the
  // searches of comments, the visits of a long chain of operators, and the
  // nodes emitted for booleans that each name the one before twice.
  const NONE = { ...ONES, instruction: 0, compare: 0, visit: 0, emitSteps: 0 };
  for (const [what, shape, key, charged] of [
    ['compares', twinIfelse(40), 'compared', { ...NONE, compare: 1 }],
    ['instructions', growIf(40), 'read', { ...NONE, instruction: 1 }],
    ['searches', `{ ${'%\n'.repeat(5000)} }`, 'searched', NONE],
    ['visits', `{ ${'sin '.repeat(20000)}}`, 'visited', { ...NONE, visit: 1 }],
    ['nodes emitted', twiceNamed(40), 'emitted', { ...NONE, emitSteps: 1 }],
  ]) {
    const stopped = compileCount(shape, 1, 1, { ...FREE, charges: charged, most: { steps: 10000, bytes: Infinity } });
    assert.equal(stopped.over, true, what);
    assert.equal(stopped.steps, 10001, what);
    assert.equal(stopped[key], 10001, what);
  }
  const nodes = compileCount(growIf(40), 1, 1, { ...FREE, most: { steps: Infinity, bytes: 10000 } });
  assert.equal(nodes.over, true);
  assert.equal(nodes.made, 10001);
  const emitted = compileCount(twiceNamed(40), 1, 1, { ...FREE, charges: { ...ONES, node: 0 }, most: { steps: Infinity, bytes: 10000 } });
  assert.equal(emitted.over, true);
  assert.equal(emitted.emitted, 10001);
});

test('build issue 139: blocks nested as deep as the most given are counted as pdf.js counts them, and one deeper ends the port as too deep, by the braces of the code and by ifs that each leave the stack longer', () => {
  for (const nested of [1, 2, 8, 256]) {
    const at = compileCount(braces(nested), 1, 1, { ...FREE, nested });
    assert.deepEqual(counts(at), counts(pdfjs(braces(nested))), `${nested} braces deep`);
    assert.equal(at.deep, false, `${nested} braces deep`);
    const past = compileCount(braces(nested + 1), 1, 1, { ...FREE, nested });
    assert.equal(past.deep, true, `${nested + 1} braces deep`);
    assert.equal(past.over, false, `${nested + 1} braces deep`);
  }
  // Braces that the compile never reaches, after two pops that it gives up
  // at, are too deep by the parser's own count.
  const unreached = (depth) => `{ pop pop ${'{ '.repeat(depth - 1)}${'} if '.repeat(depth - 1)}}`;
  for (const nested of [2, 8, 256]) {
    const at = compileCount(unreached(nested), 1, 1, { ...FREE, nested });
    assert.deepEqual(counts(at), counts(pdfjs(unreached(nested))), `${nested} braces deep, not reached`);
    assert.equal(at.deep, false, `${nested} braces deep, not reached`);
    assert.equal(compileCount(unreached(nested + 1), 1, 1, { ...FREE, nested }).deep, true, `${nested + 1} braces deep, not reached`);
  }
  // On ifs that each leave the stack longer (grown), pdf.js's compile is as
  // many calls deep as there are ifs, and one.
  for (const nested of [2, 8, 256]) {
    const own = pdfjs(grown(nested - 1));
    assert.equal(own.ended, 'none');
    const at = compileCount(grown(nested - 1), 1, 1, { ...FREE, nested });
    assert.deepEqual(counts(at), counts(own), `${nested - 1} ifs`);
    assert.equal(at.deep, false, `${nested - 1} ifs`);
    assert.equal(compileCount(grown(nested), 1, 1, { ...FREE, nested }).deep, true, `${nested} ifs`);
  }
});

test("build issue 139: a compare that goes 200,000 nodes deep, which is past the end of pdf.js's stack, is counted by the port to its end", () => {
  // Two chains of 200,000 operators over two values, taken from each other:
  // the compare goes down both to the two values, which differ.
  const chain = 'sin cos '.repeat(100000);
  const code = `{ ${chain}exch ${chain}sub }`;
  assert.throws(() => pdfjs(code, 2), { name: 'RangeError', message: 'Maximum call stack size exceeded' });
  const port = compileCount(code, 2, 1, FREE);
  assert.equal(port.over, false);
  assert.equal(port.compared, 200001);
});

test("build issue 139: a chain of 200,000 operators over one value, down which pdf.js's #markShared goes past the end of its stack, is visited and counted as emitted by the port to its end", () => {
  const code = `{ ${'sin cos '.repeat(100000)}}`;
  assert.throws(() => pdfjs(code), { name: 'RangeError', message: 'Maximum call stack size exceeded' });
  const port = compileCount(code, 1, 1, FREE);
  assert.equal(port.over, false);
  // The 200,000 operators and the value under them, each once.
  assert.equal(port.visited, 200001);
  assert.equal(port.emitted, 200001);
});

test("build issue 139: the port counts the bytes pdf.js's searches for the line ends of many comments pass, which grow with the square of the comments", () => {
  // No carriage return in the code, so pdf.js searches to its end for each
  // comment. At twice the comments the bytes searched are four times as many.
  const code = (comments) => `{ ${'%\n'.repeat(comments)}}`;
  const few = sameCounts(code(500));
  const more = sameCounts(code(1000));
  assert.ok(more.searched > 3.9 * few.searched && more.searched < 4.1 * few.searched, `${few.searched} and ${more.searched}`);
  // Each comment's search for a line feed passes no byte, and its search for
  // a carriage return passes every byte to the end: for n comments, n
  // squared and n bytes. For 200,000 comments that is 40 thousand million
  // bytes.
  assert.equal(few.searched, 500 ** 2 + 500);
  const many = compileCount(code(200000), 1, 1, FREE);
  assert.equal(many.searched, 200000 ** 2 + 200000, 'the bytes searched');
});
