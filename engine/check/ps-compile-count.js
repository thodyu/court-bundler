'use strict';

// What pdf.js's compile of a PostScript function's code does, counted (build issue 139).
// pdf.js compiles the code of a /FunctionType 4 function at each parse of the
// function, and the work of that compile is not bounded by the length of the
// code. It compares two values by going down both with no memory of what it
// compared, so two equal values that each name the one before twice take a
// number of compares that doubles with each operator. For an if that leaves
// the stack longer it reads the rest of the block twice, so such ifs in a row
// double the instructions it reads and the nodes it makes. Its lexer searches
// the code to its end for each comment, and never ends on a number it cannot
// read. No charge by the byte prices any of these, so the page cap counts the
// compile with this port, which goes the way pdf.js goes and makes no code.
//
// pdf.js then compiles the tree to WebAssembly, and that compile is not
// bounded by the tree. It keeps a node that is named more than once in a
// local and reads the local where the node is a value, but where the node is
// a condition it compiles the node again. So a boolean that names the one
// before twice doubles the nodes it emits, and a condition is compiled again
// for each ternary over it. The port counts those nodes too.
//
// Ported from the PostScript lexer (TOKEN and Lexer), the parser (PS_NODE,
// the node classes, Parser and parsePostScriptFunction) and the compile to a
// tree (_nodesEqual, _evalBinaryConst, _evalUnaryConst, _unaryValueType,
// _binaryValueType and PSStackToTree, with its #markShared) in pdf.js
// 6.4.299, src/core/postscript/lexer.js and src/core/postscript/ast.js, as
// built in pdfjs-dist/legacy/build/pdf.worker.mjs from line 34887 to line
// 35913, and from the walk of the compiler to WebAssembly (compile,
// _compileNode, _compileNodeImpl, _compileUnaryNode, _compileBinaryNode,
// _compileBitwiseOperandI32, _compileNodeAsBoolI32 and _compileTernaryNode
// of PsWasmCompiler), src/core/postscript/wasm_compiler.js, from line 36880
// to line 37333. Copyright 2024 Mozilla Foundation, under the Apache
// License, Version 2.0, whose text is the LICENSE file of the pdfjs-dist
// package. The changes:
//
// It counts and compiles nothing. Six counts are kept as it goes: each
// instruction the compile reads (_evalBlockFrom), each pair of nodes compared
// (_nodesEqual), each node made, by the parser and by the compile, each
// byte a comment's two searches for its line end pass (_skipComment), each
// visit #markShared makes of the tree the outputs reach, and each node the
// compiler to WebAssembly begins to compile for the outputs the function
// has: each call of _compileNode, and each node _compileNodeAsBoolI32
// compiles itself. Each count is charged as it is made, in steps or in
// bytes, by the charges given, and the port stops just past the most steps
// or the most bytes given.
//
// Of the compiler to WebAssembly it keeps the walk alone: which nodes are
// compiled, how often and in what order, the shared nodes pdf.js keeps in a
// local, the conditions it compiles past that local, and the two nodes at
// which it gives the compile up. It leaves out the code pdf.js writes for a
// node, whose bytes differ with the operator, the locals it gives out and
// takes back, the module it puts together and the WebAssembly module made of
// it. It leaves out one branch of _compileStandardBinaryNode, for a node
// that names one node twice that is not shared, since #markShared marks
// every such node as shared and no code reaches the branch. And it leaves
// out pdf.js's compiler to its own code, which reads the local of a shared
// node wherever the node is named and so emits no node more often than the
// tree names it, and the interpreter.
//
// It visits the tree and walks the compile from lists of its own, where
// pdf.js's visit and its compiler call themselves, so a tree that goes deep
// cannot pass the end of the port's stack, as it passes pdf.js's. It keeps
// the nodes a visit has met in a set and marks a node as shared when it
// meets it again, where pdf.js counts each node's visits in a map and marks
// the nodes in a pass over the map at the end. That pass is not counted on
// its own: it takes one turn for each node the visits met, so the charge a
// visit is given holds it.
//
// It compares two nodes from a list of pairs of its own, in the order pdf.js
// compares them, where pdf.js's compare calls itself. So a compare that goes
// deep cannot pass the end of the port's stack, as it passes pdf.js's.
//
// It keeps where a comment's search last found each line end, and searches
// again only past there, so the port's own searches read each byte of the
// code once. The bytes counted are those pdf.js's searches pass.
//
// It ends at a number token that left the lexer where it was. pdf.js's lexer
// gives a number and does not move on where a sign or a point has no digits
// after it, or where the number read is not finite (_getNumber), so its
// parser adds a number for ever. The port ends there and says so (endless).
//
// It ends where blocks are nested deeper than the most given, by the braces
// of the code or by ifs that each leave the stack longer, for each of which
// pdf.js's compile calls itself once more, and says so (deep). pdf.js goes on
// to the end of its own stack.
//
// Where pdf.js's parser throws, the port ends with the counts up to there.

// The tokens, numbered as pdf.js numbers them.
const TOKEN = {
  number: 0,
  lbrace: 1,
  rbrace: 2,
  true: 3,
  false: 4,
  add: 5,
  sub: 6,
  mul: 7,
  div: 8,
  idiv: 9,
  mod: 10,
  exp: 11,
  eq: 12,
  ne: 13,
  gt: 14,
  ge: 15,
  lt: 16,
  le: 17,
  and: 18,
  or: 19,
  xor: 20,
  bitshift: 21,
  abs: 22,
  neg: 23,
  ceiling: 24,
  floor: 25,
  round: 26,
  truncate: 27,
  not: 28,
  sqrt: 29,
  sin: 30,
  cos: 31,
  ln: 32,
  log: 33,
  atan: 34,
  cvi: 35,
  cvr: 36,
  dup: 37,
  exch: 38,
  pop: 39,
  copy: 40,
  index: 41,
  roll: 42,
  if: 43,
  ifelse: 44,
  eof: 45,
  min: 46,
  max: 47,
};

// The one token of each kind but a number, and those the lexer gives for a
// word, as pdf.js's #initSingletons makes them: the words from true to
// ifelse. Any other word, min, max and eof among them, reads as the number 0.
const SINGLETONS = Object.create(null);
const OPERATOR_SINGLETONS = Object.create(null);
for (const [name, id] of Object.entries(TOKEN)) {
  if (name === 'number') continue;
  const isOperator = id >= TOKEN.true && id <= TOKEN.ifelse;
  const token = { id, value: isOperator ? name : null, stuck: false };
  SINGLETONS[name] = token;
  if (isOperator) OPERATOR_SINGLETONS[name] = token;
}

const PS_VALUE_TYPE = { numeric: 0, boolean: 1, unknown: 2 };
const PS_NODE = { program: 0, block: 1, number: 2, operator: 3, if: 4, ifelse: 5, arg: 6, const: 7, unary: 8, binary: 9, ternary: 10 };

// The most values pdf.js's compile holds on its stack.
const MAX_STACK_SIZE = 100;

const BINARY_OPS = new Set([TOKEN.add, TOKEN.sub, TOKEN.mul, TOKEN.div, TOKEN.idiv, TOKEN.mod, TOKEN.exp, TOKEN.atan, TOKEN.eq, TOKEN.ne, TOKEN.gt, TOKEN.ge, TOKEN.lt, TOKEN.le, TOKEN.and, TOKEN.or, TOKEN.xor, TOKEN.bitshift]);
const UNARY_OPS = new Set([TOKEN.abs, TOKEN.neg, TOKEN.ceiling, TOKEN.floor, TOKEN.round, TOKEN.truncate, TOKEN.sqrt, TOKEN.sin, TOKEN.cos, TOKEN.ln, TOKEN.log, TOKEN.cvi, TOKEN.cvr, TOKEN.not]);
const IDEMPOTENT_UNARY = new Set([TOKEN.abs, TOKEN.ceiling, TOKEN.cvi, TOKEN.cvr, TOKEN.floor, TOKEN.round, TOKEN.truncate]);
const NEGATED_COMPARISON = new Map([
  [TOKEN.eq, TOKEN.ne],
  [TOKEN.ne, TOKEN.eq],
  [TOKEN.lt, TOKEN.ge],
  [TOKEN.le, TOKEN.gt],
  [TOKEN.gt, TOKEN.le],
  [TOKEN.ge, TOKEN.lt],
]);

// What the port throws to end a count: past the most steps or bytes, at a
// number token the lexer does not move on from, at blocks nested too deep,
// and where pdf.js's parser throws a FormatError.
const OVER = new Error('past the most the count may take');
const ENDLESS = new Error('a number the lexer does not move on from');
const DEEP = new Error('blocks nested deeper than the most');
const BAD = new Error('code pdf.js does not parse');

// The six counts of one compile, each charged as it is made: a step count
// in steps, the nodes made in bytes and the nodes emitted in both, by the
// charges given. It throws OVER just past the most steps or the most bytes.
class Tally {
  constructor(charges, most) {
    this.charges = charges;
    this.most = most;
    this.read = 0;
    this.compared = 0;
    this.made = 0;
    this.searched = 0;
    this.visited = 0;
    this.emitted = 0;
    this.steps = 0;
    this.bytes = 0;
  }

  step(n) {
    this.steps += n;
    if (this.steps > this.most.steps) throw OVER;
  }

  instruction() {
    this.read++;
    this.step(this.charges.instruction);
  }

  pair() {
    this.compared++;
    this.step(this.charges.compare);
  }

  grow(n) {
    this.bytes += n;
    if (this.bytes > this.most.bytes) throw OVER;
  }

  node() {
    this.made++;
    this.grow(this.charges.node);
  }

  search(bytes) {
    this.searched += bytes;
    this.step(bytes / this.charges.searchedAStep);
  }

  visit() {
    this.visited++;
    this.step(this.charges.visit);
  }

  emit() {
    this.emitted++;
    this.grow(this.charges.emitBytes);
    this.step(this.charges.emitSteps);
  }
}

class Lexer {
  constructor(data, tally) {
    this.data = data;
    this.pos = 0;
    this.len = data.length;
    this._numberPattern = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/iy;
    this._identifierPattern = /[a-z]+/y;
    this.tally = tally;
    // Where the last search found a line feed and a carriage return, or len
    // where it found none.
    this.ends = { '\n': -1, '\r': -1 };
  }

  // Where the first ch at or after pos is, or len where there is none, as
  // pdf.js's indexOf from pos finds it. The place last found is kept while
  // pos has not passed it.
  _endAhead(ch) {
    if (this.ends[ch] < this.pos) {
      const at = this.data.indexOf(ch, this.pos);
      this.ends[ch] = at < 0 ? this.len : at;
    }
    return this.ends[ch];
  }

  _skipComment() {
    const lf = this._endAhead('\n');
    const cr = this._endAhead('\r');
    this.tally.search(lf - this.pos + (cr - this.pos));
    const eol = Math.min(lf, cr);
    this.pos = Math.min(eol + 1, this.len);
  }

  _getNumber() {
    this._numberPattern.lastIndex = this.pos;
    const match = this._numberPattern.exec(this.data);
    if (!match) return { id: TOKEN.number, value: 0, stuck: true };
    const number = parseFloat(match[0]);
    if (!Number.isFinite(number)) return { id: TOKEN.number, value: 0, stuck: true };
    this.pos = this._numberPattern.lastIndex;
    return { id: TOKEN.number, value: number, stuck: false };
  }

  _getOperator() {
    this._identifierPattern.lastIndex = this.pos;
    const match = this._identifierPattern.exec(this.data);
    if (!match) {
      return { id: TOKEN.number, value: 0, stuck: true };
    }
    this.pos = this._identifierPattern.lastIndex;
    const op = match[0];
    const token = OPERATOR_SINGLETONS[op];
    return token ?? { id: TOKEN.number, value: 0, stuck: false };
  }

  next() {
    while (this.pos < this.len) {
      const ch = this.data.charCodeAt(this.pos++);
      switch (ch) {
        case 0x00:
        case 0x09:
        case 0x0a:
        case 0x0c:
        case 0x0d:
        case 0x20:
          break;
        case 0x25:
          this._skipComment();
          break;
        case 0x7b:
          return SINGLETONS.lbrace;
        case 0x7d:
          return SINGLETONS.rbrace;
        case 0x2b:
        case 0x2d:
          this.pos--;
          return this._getNumber();
        case 0x2e:
          this.pos--;
          return this._getNumber();
        default:
          if (ch >= 0x30 && ch <= 0x39) {
            this.pos--;
            return this._getNumber();
          }
          if (ch >= 0x61 && ch <= 0x7a) {
            this.pos--;
            return this._getOperator();
          }
          return { id: TOKEN.number, value: 0, stuck: false };
      }
    }
    return SINGLETONS.eof;
  }
}

class Parser {
  constructor(lexer, tally, nested) {
    this.lexer = lexer;
    this.tally = tally;
    this.nested = nested;
    this._token = null;
  }

  static _isRegularOperator(id) {
    return id >= TOKEN.true && id < TOKEN.if;
  }

  // A node of the parser, counted as made.
  _node(node) {
    this.tally.node();
    return node;
  }

  _advance() {
    this._token = this.lexer.next();
  }

  _expect(id) {
    if (this._token.id !== id) throw BAD;
    const tok = this._token;
    this._advance();
    return tok;
  }

  parse() {
    this._advance();
    this._expect(TOKEN.lbrace);
    const block = this._parseBlock(1);
    this._expect(TOKEN.rbrace);
    return this._node({ type: PS_NODE.program, body: block });
  }

  // depth is how many blocks deep this one is, the code's own the first.
  _parseBlock(depth) {
    if (depth > this.nested) throw DEEP;
    const instructions = [];
    while (true) {
      const tok = this._token;
      switch (tok.id) {
        case TOKEN.number:
          // pdf.js's lexer gives this token again at each call, so its
          // parser never leaves this case.
          if (tok.stuck) throw ENDLESS;
          instructions.push(this._node({ type: PS_NODE.number, value: tok.value }));
          this._advance();
          break;
        case TOKEN.lbrace: {
          this._advance();
          const thenBlock = this._parseBlock(depth + 1);
          this._expect(TOKEN.rbrace);
          if (this._token.id === TOKEN.if) {
            this._advance();
            instructions.push(this._node({ type: PS_NODE.if, then: thenBlock }));
          } else if (this._token.id === TOKEN.lbrace) {
            this._advance();
            const elseBlock = this._parseBlock(depth + 1);
            this._expect(TOKEN.rbrace);
            this._expect(TOKEN.ifelse);
            instructions.push(this._node({ type: PS_NODE.ifelse, then: thenBlock, otherwise: elseBlock }));
          } else {
            throw BAD;
          }
          break;
        }
        case TOKEN.rbrace:
        case TOKEN.eof:
          return this._node({ type: PS_NODE.block, instructions });
        case TOKEN.if:
        case TOKEN.ifelse:
          throw BAD;
        default:
          if (Parser._isRegularOperator(tok.id)) {
            instructions.push(this._node({ type: PS_NODE.operator, op: tok.id }));
            this._advance();
            break;
          }
          throw BAD;
      }
    }
  }
}

function _evalBinaryConst(op, a, b) {
  switch (op) {
    case TOKEN.add:
      return a + b;
    case TOKEN.sub:
      return a - b;
    case TOKEN.mul:
      return a * b;
    case TOKEN.div:
      return b !== 0 ? a / b : 0;
    case TOKEN.idiv:
      return b !== 0 ? Math.trunc(a / b) : 0;
    case TOKEN.mod:
      return b !== 0 ? a - Math.trunc(a / b) * b : 0;
    case TOKEN.exp: {
      const r = a ** b;
      return Number.isFinite(r) ? r : undefined;
    }
    case TOKEN.atan: {
      let deg = Math.atan2(a, b) * (180 / Math.PI);
      if (deg < 0) deg += 360;
      return deg;
    }
    case TOKEN.eq:
      return a === b;
    case TOKEN.ne:
      return a !== b;
    case TOKEN.gt:
      return a > b;
    case TOKEN.ge:
      return a >= b;
    case TOKEN.lt:
      return a < b;
    case TOKEN.le:
      return a <= b;
    case TOKEN.and:
      return typeof a === 'boolean' ? a && b : (a & b) | 0;
    case TOKEN.or:
      return typeof a === 'boolean' ? a || b : a | b | 0;
    case TOKEN.xor:
      return typeof a === 'boolean' ? a !== b : (a ^ b) | 0;
    case TOKEN.bitshift:
      return b >= 0 ? (a << b) | 0 : (a >> -b) | 0;
    case TOKEN.min:
      return Math.min(a, b);
    case TOKEN.max:
      return Math.max(a, b);
    default:
      return undefined;
  }
}

function _evalUnaryConst(op, v) {
  switch (op) {
    case TOKEN.abs:
      return Math.abs(v);
    case TOKEN.neg:
      return -v;
    case TOKEN.ceiling:
      return Math.ceil(v);
    case TOKEN.floor:
      return Math.floor(v);
    case TOKEN.round:
      return Math.round(v);
    case TOKEN.truncate:
      return Math.trunc(v);
    case TOKEN.sqrt: {
      const r = Math.sqrt(v);
      return Number.isFinite(r) ? r : undefined;
    }
    case TOKEN.sin:
      return Math.sin(((v % 360) * Math.PI) / 180);
    case TOKEN.cos:
      return Math.cos(((v % 360) * Math.PI) / 180);
    case TOKEN.ln: {
      const r = Math.log(v);
      return Number.isFinite(r) ? r : undefined;
    }
    case TOKEN.log: {
      const r = Math.log10(v);
      return Number.isFinite(r) ? r : undefined;
    }
    case TOKEN.cvi:
      return Math.trunc(v);
    case TOKEN.cvr:
      return v;
    case TOKEN.not:
      return typeof v === 'boolean' ? !v : ~v;
    default:
      return undefined;
  }
}

function _unaryValueType(op, operandType) {
  return op === TOKEN.not ? operandType : PS_VALUE_TYPE.numeric;
}

function _binaryValueType(op, firstType, secondType) {
  switch (op) {
    case TOKEN.eq:
    case TOKEN.ne:
    case TOKEN.gt:
    case TOKEN.ge:
    case TOKEN.lt:
    case TOKEN.le:
      return PS_VALUE_TYPE.boolean;
    case TOKEN.and:
    case TOKEN.or:
    case TOKEN.xor:
      return firstType === secondType && firstType !== PS_VALUE_TYPE.unknown ? firstType : PS_VALUE_TYPE.unknown;
    default:
      return PS_VALUE_TYPE.numeric;
  }
}

class PSStackToTree {
  constructor(tally, nested) {
    this.tally = tally;
    this.nested = nested;
    this._failed = false;
  }

  _arg(index) {
    this.tally.node();
    return { type: PS_NODE.arg, index, valueType: PS_VALUE_TYPE.numeric };
  }

  _const(value) {
    this.tally.node();
    return { type: PS_NODE.const, value, valueType: typeof value === 'boolean' ? PS_VALUE_TYPE.boolean : PS_VALUE_TYPE.numeric };
  }

  _unary(op, operand, valueType = PS_VALUE_TYPE.unknown) {
    this.tally.node();
    return { type: PS_NODE.unary, op, operand, valueType };
  }

  _binary(op, first, second, valueType = PS_VALUE_TYPE.unknown) {
    this.tally.node();
    return { type: PS_NODE.binary, op, first, second, valueType };
  }

  _ternary(cond, then, otherwise, valueType = PS_VALUE_TYPE.unknown) {
    this.tally.node();
    return { type: PS_NODE.ternary, cond, then, otherwise, valueType };
  }

  // Whether pdf.js's _nodesEqual gives true for a and b. Each pair it would
  // be called with is counted, in its order: a pair that differs ends the
  // whole compare, and the parts of a pair that may be equal are compared
  // first to last.
  _nodesEqual(a, b) {
    const pairs = [a, b];
    while (pairs.length) {
      const y = pairs.pop();
      const x = pairs.pop();
      this.tally.pair();
      if (x === y) continue;
      if (x.type !== y.type) return false;
      switch (x.type) {
        case PS_NODE.arg:
          if (x.index !== y.index) return false;
          break;
        case PS_NODE.const:
          if (x.value !== y.value) return false;
          break;
        case PS_NODE.unary:
          if (x.op !== y.op) return false;
          pairs.push(x.operand, y.operand);
          break;
        case PS_NODE.binary:
          if (x.op !== y.op) return false;
          pairs.push(x.second, y.second, x.first, y.first);
          break;
        case PS_NODE.ternary:
          pairs.push(x.otherwise, y.otherwise, x.then, y.then, x.cond, y.cond);
          break;
        default:
          return false;
      }
    }
    return true;
  }

  // The stack the code leaves, its shared nodes marked, or null where pdf.js
  // gives the compile up.
  evaluate(program, numInputs) {
    this._failed = false;
    if (numInputs > MAX_STACK_SIZE) return null;
    const stack = [];
    for (let i = 0; i < numInputs; i++) stack.push(this._arg(i));
    this._evalBlock(program.body, stack, 1);
    if (this._failed) return null;
    this._markShared(stack);
    return stack;
  }

  // Marks each node that the outputs reach more than once as shared, as
  // pdf.js's #markShared does: an operator node met again, from an output
  // or from a node met for the first time. Each visit is counted, one of a
  // value of the function or of a constant too. pdf.js's visit calls itself
  // for each operand of a node it meets for the first time, and the port
  // takes its nodes from a list, in another order, which marks the same
  // nodes in as many visits.
  _markShared(outputs) {
    const met = new Set();
    const nodes = outputs.slice();
    while (nodes.length) {
      const node = nodes.pop();
      this.tally.visit();
      if (node.type === PS_NODE.arg || node.type === PS_NODE.const) continue;
      if (met.has(node)) {
        node.shared = true;
        continue;
      }
      met.add(node);
      if (node.type === PS_NODE.unary) nodes.push(node.operand);
      else if (node.type === PS_NODE.binary) nodes.push(node.first, node.second);
      else nodes.push(node.cond, node.then, node.otherwise);
    }
  }

  _evalBlock(block, stack, calls) {
    this._evalBlockFrom(block.instructions, 0, stack, calls);
  }

  // calls is how many calls of this function are open, this one counted.
  _evalBlockFrom(instructions, startIdx, stack, calls) {
    if (calls > this.nested) throw DEEP;
    for (let idx = startIdx; idx < instructions.length; idx++) {
      if (this._failed) break;
      this.tally.instruction();
      const instr = instructions[idx];
      switch (instr.type) {
        case PS_NODE.number:
          stack.push(this._const(instr.value));
          if (stack.length > MAX_STACK_SIZE) this._failed = true;
          break;
        case PS_NODE.operator:
          this._evalOp(instr.op, stack);
          break;
        case PS_NODE.if: {
          if (stack.length < 1) {
            this._failed = true;
            break;
          }
          const cond = stack.pop();
          const saved = stack.slice();
          this._evalBlock(instr.then, stack, calls + 1);
          if (this._failed) break;
          if (stack.length === saved.length) {
            for (let i = 0; i < stack.length; i++) {
              if (stack[i] !== saved[i]) stack[i] = this._makeTernary(cond, stack[i], saved[i]);
            }
          } else if (stack.length > saved.length) {
            if (cond.type === PS_NODE.const) {
              if (!cond.value) {
                stack.length = 0;
                stack.push(...saved);
              }
              break;
            }
            const trueStack = stack.slice();
            this._evalBlockFrom(instructions, idx + 1, trueStack, calls + 1);
            if (this._failed) break;
            const falseStack = saved;
            this._evalBlockFrom(instructions, idx + 1, falseStack, calls + 1);
            if (this._failed) break;
            if (trueStack.length !== falseStack.length) {
              const zero = this._const(0);
              while (trueStack.length < falseStack.length) trueStack.push(zero);
              while (falseStack.length < trueStack.length) falseStack.push(zero);
            }
            stack.length = 0;
            for (let i = 0; i < trueStack.length; i++) stack.push(this._makeTernary(cond, trueStack[i], falseStack[i]));
            return;
          } else {
            this._failed = true;
          }
          break;
        }
        case PS_NODE.ifelse: {
          if (stack.length < 1) {
            this._failed = true;
            break;
          }
          const cond = stack.pop();
          const snapshot = stack.slice();
          const thenStack = snapshot.slice();
          this._evalBlock(instr.then, thenStack, calls + 1);
          if (this._failed) break;
          const elseStack = snapshot.slice();
          this._evalBlock(instr.otherwise, elseStack, calls + 1);
          if (this._failed) break;
          if (thenStack.length !== elseStack.length) {
            const zero = this._const(0);
            while (thenStack.length < elseStack.length) thenStack.push(zero);
            while (elseStack.length < thenStack.length) elseStack.push(zero);
          }
          stack.length = 0;
          for (let i = 0; i < thenStack.length; i++) stack.push(this._makeTernary(cond, thenStack[i], elseStack[i]));
          break;
        }
      }
    }
  }

  _evalOp(op, stack) {
    if (BINARY_OPS.has(op)) {
      if (stack.length < 2) {
        this._failed = true;
        return;
      }
      const first = stack.pop();
      const second = stack.pop();
      stack.push(this._makeBinary(op, first, second));
      return;
    }
    if (UNARY_OPS.has(op)) {
      if (stack.length < 1) {
        this._failed = true;
        return;
      }
      stack.push(this._makeUnary(op, stack.pop()));
      return;
    }
    switch (op) {
      case TOKEN.true:
        stack.push(this._const(true));
        if (stack.length > MAX_STACK_SIZE) this._failed = true;
        break;
      case TOKEN.false:
        stack.push(this._const(false));
        if (stack.length > MAX_STACK_SIZE) this._failed = true;
        break;
      case TOKEN.dup:
        if (stack.length < 1) {
          this._failed = true;
          break;
        }
        stack.push(stack.at(-1));
        if (stack.length > MAX_STACK_SIZE) this._failed = true;
        break;
      case TOKEN.exch: {
        if (stack.length < 2) {
          this._failed = true;
          break;
        }
        const a = stack.pop();
        const b = stack.pop();
        stack.push(a, b);
        break;
      }
      case TOKEN.pop:
        if (stack.length < 1) {
          this._failed = true;
          break;
        }
        stack.pop();
        break;
      case TOKEN.copy: {
        if (stack.length < 1) {
          this._failed = true;
          break;
        }
        const nNode = stack.pop();
        if (nNode.type === PS_NODE.const) {
          const n = nNode.value | 0;
          if (n === 0) {
            // pdf.js copies nothing.
          } else if (n < 0 || n > stack.length) {
            this._failed = true;
          } else {
            stack.push(...stack.slice(-n));
            if (stack.length > MAX_STACK_SIZE) this._failed = true;
          }
        } else {
          this._failed = true;
        }
        break;
      }
      case TOKEN.index: {
        if (stack.length < 1) {
          this._failed = true;
          break;
        }
        const nNode = stack.pop();
        if (nNode.type === PS_NODE.const) {
          const n = nNode.value | 0;
          if (n < 0 || n >= stack.length) this._failed = true;
          else stack.push(stack.at(-n - 1));
        } else {
          this._failed = true;
        }
        break;
      }
      case TOKEN.roll: {
        if (stack.length < 2) {
          this._failed = true;
          break;
        }
        const jNode = stack.pop();
        const nNode = stack.pop();
        if (nNode.type === PS_NODE.const && jNode.type === PS_NODE.const) {
          const n = nNode.value | 0;
          if (n === 0) {
            // pdf.js rolls nothing.
          } else if (n < 0 || n > stack.length) {
            this._failed = true;
          } else {
            const j = (((jNode.value | 0) % n) + n) % n;
            if (j > 0) {
              const slice = stack.splice(-n, n);
              stack.push(...slice.slice(n - j), ...slice.slice(0, n - j));
            }
          }
        } else {
          this._failed = true;
        }
        break;
      }
      default:
        this._failed = true;
        break;
    }
  }

  _makeBinary(op, first, second) {
    if (first.type === PS_NODE.const && second.type === PS_NODE.const) {
      const v = _evalBinaryConst(op, second.value, first.value);
      if (v !== undefined) return this._const(v);
    }
    if (this._nodesEqual(first, second)) {
      switch (op) {
        case TOKEN.sub:
          return this._const(0);
        case TOKEN.xor:
          return this._const(first.valueType === PS_VALUE_TYPE.boolean ? false : 0);
        case TOKEN.and:
        case TOKEN.or:
          return first;
        case TOKEN.min:
        case TOKEN.max:
          return first;
        case TOKEN.eq:
        case TOKEN.ge:
        case TOKEN.le:
          return this._const(true);
        case TOKEN.ne:
        case TOKEN.gt:
        case TOKEN.lt:
          return this._const(false);
      }
    }
    if (first.type === PS_NODE.const) {
      const b = first.value;
      switch (op) {
        case TOKEN.add:
          if (b === 0) return second;
          break;
        case TOKEN.sub:
          if (b === 0) return second;
          break;
        case TOKEN.mul:
          if (b === 1) return second;
          if (b === 0) return first;
          if (b === -1) return this._makeUnary(TOKEN.neg, second);
          break;
        case TOKEN.div:
          if (b !== 0) return this._makeBinary(TOKEN.mul, this._const(1 / b), second);
          break;
        case TOKEN.idiv:
          if (b === 1) return second;
          break;
        case TOKEN.exp:
          if (b === 1) return second;
          if (b === -1) return this._makeBinary(TOKEN.div, second, this._const(1));
          if (b === 0.5) return this._makeUnary(TOKEN.sqrt, second);
          if (b === 0.25) {
            const sqrtOnce = this._makeUnary(TOKEN.sqrt, second);
            return this._makeUnary(TOKEN.sqrt, sqrtOnce);
          }
          if (b === 2) return this._makeBinary(TOKEN.mul, second, second);
          if (b === 3) return this._makeBinary(TOKEN.mul, this._makeBinary(TOKEN.mul, second, second), second);
          if (b === 4) {
            const square = this._makeBinary(TOKEN.mul, second, second);
            return this._makeBinary(TOKEN.mul, square, square);
          }
          if (b === 0) return this._const(1);
          break;
        case TOKEN.and:
          if (b === true) return second;
          if (b === false) return first;
          break;
        case TOKEN.or:
          if (b === false) return second;
          if (b === true) return first;
          break;
        case TOKEN.min:
          if (second.type === PS_NODE.binary && second.op === TOKEN.max && second.first.type === PS_NODE.const && second.first.value >= b) return first;
          break;
        case TOKEN.max:
          if (second.type === PS_NODE.binary && second.op === TOKEN.min && second.first.type === PS_NODE.const && second.first.value <= b) return first;
          break;
      }
    }
    if (second.type === PS_NODE.const) {
      const a = second.value;
      switch (op) {
        case TOKEN.add:
          if (a === 0) return first;
          break;
        case TOKEN.sub:
          if (a === 0) return this._makeUnary(TOKEN.neg, first);
          break;
        case TOKEN.mul:
          if (a === 1) return first;
          if (a === 0) return second;
          if (a === -1) return this._makeUnary(TOKEN.neg, first);
          break;
        case TOKEN.and:
          if (a === true) return first;
          if (a === false) return second;
          break;
        case TOKEN.or:
          if (a === false) return first;
          if (a === true) return second;
          break;
      }
    }
    return this._binary(op, first, second, _binaryValueType(op, first.valueType, second.valueType));
  }

  _makeUnary(op, operand) {
    if (operand.type === PS_NODE.const) {
      const v = _evalUnaryConst(op, operand.value);
      if (v !== undefined) return this._const(v);
    }
    if (op === TOKEN.not && operand.type === PS_NODE.binary) {
      const negated = NEGATED_COMPARISON.get(operand.op);
      if (negated !== undefined) return this._binary(negated, operand.first, operand.second, PS_VALUE_TYPE.boolean);
    }
    if (op === TOKEN.neg && operand.type === PS_NODE.binary && operand.op === TOKEN.sub) return this._makeBinary(TOKEN.sub, operand.second, operand.first);
    if (operand.type === PS_NODE.unary) {
      if ((op === TOKEN.neg && operand.op === TOKEN.neg) || (op === TOKEN.not && operand.op === TOKEN.not)) return operand.operand;
      if (op === TOKEN.abs && operand.op === TOKEN.neg) return this._makeUnary(TOKEN.abs, operand.operand);
      if (IDEMPOTENT_UNARY.has(op) && op === operand.op) return operand;
    }
    return this._unary(op, operand, _unaryValueType(op, operand.valueType));
  }

  _makeTernary(cond, then, otherwise) {
    if (cond.type === PS_NODE.const) return cond.value ? then : otherwise;
    if (this._nodesEqual(then, otherwise)) return then;
    if (then.type === PS_NODE.const && otherwise.type === PS_NODE.const) {
      if (then.value === true && otherwise.value === false) return cond;
      if (then.value === false && otherwise.value === true) return this._makeUnary(TOKEN.not, cond);
    }
    if (cond.type === PS_NODE.binary) {
      const { op: cop, first: cf, second: cs } = cond;
      if (cop === TOKEN.gt || cop === TOKEN.ge) {
        if (this._nodesEqual(then, cf) && this._nodesEqual(otherwise, cs)) return this._makeBinary(TOKEN.min, cf, cs);
        if (this._nodesEqual(then, cs) && this._nodesEqual(otherwise, cf)) return this._makeBinary(TOKEN.max, cf, cs);
      } else if (cop === TOKEN.lt || cop === TOKEN.le) {
        if (this._nodesEqual(then, cf) && this._nodesEqual(otherwise, cs)) return this._makeBinary(TOKEN.max, cf, cs);
        if (this._nodesEqual(then, cs) && this._nodesEqual(otherwise, cf)) return this._makeBinary(TOKEN.min, cf, cs);
      }
    }
    return this._ternary(cond, then, otherwise, then.valueType === otherwise.valueType ? then.valueType : PS_VALUE_TYPE.unknown);
  }
}

// The ways pdf.js's compiler to WebAssembly takes a node: as a value
// (_compileNode), as a condition (_compileNodeAsBoolI32), and as an operand
// of a bitwise and, or or xor (_compileBitwiseOperandI32), which takes a
// boolean as a condition and anything else as a value.
const AS_VALUE = 0;
const AS_CONDITION = 1;
const AS_BITS = 2;

const COMPARISONS = new Set([TOKEN.eq, TOKEN.ne, TOKEN.lt, TOKEN.le, TOKEN.gt, TOKEN.ge]);
const BITWISE = new Set([TOKEN.and, TOKEN.or, TOKEN.xor]);

class PsWasmCompiler {
  constructor(tally) {
    this.tally = tally;
    // The shared nodes compiled as a value so far, each of which pdf.js
    // keeps in a local of its own (_sharedLocals).
    this._kept = new Set();
  }

  // Counts each node pdf.js's compile emits for the first numOutputs values
  // of outputs, the stack PSStackToTree gave, and stops where pdf.js gives
  // the compile up.
  compile(outputs, numOutputs) {
    if (!outputs || outputs.length < numOutputs) return;
    for (let i = 0; i < numOutputs; i++) {
      if (!this._compile(outputs[i])) return;
    }
  }

  // Whether pdf.js compiles all of the value output. Each node is counted
  // where pdf.js begins to compile it, in pdf.js's order: the nodes still to
  // compile are kept last to first in a list, each with the way it is taken.
  _compile(output) {
    const todo = [output, AS_VALUE];
    while (todo.length) {
      let how = todo.pop();
      const node = todo.pop();
      this.tally.emit();
      if (how === AS_BITS) how = node.valueType === PS_VALUE_TYPE.boolean ? AS_CONDITION : AS_VALUE;
      if (how === AS_CONDITION) {
        // What _compileNodeAsBoolI32 compiles itself, with no look at the
        // local of a shared node: a comparison, a boolean and, or or xor,
        // and a boolean not. Anything else it compiles as a value.
        if (node.type === PS_NODE.binary && COMPARISONS.has(node.op)) {
          todo.push(node.first, AS_VALUE, node.second, AS_VALUE);
          continue;
        }
        if (node.type === PS_NODE.binary && node.valueType === PS_VALUE_TYPE.boolean && BITWISE.has(node.op)) {
          todo.push(node.first, AS_CONDITION, node.second, AS_CONDITION);
          continue;
        }
        if (node.type === PS_NODE.unary && node.op === TOKEN.not && node.valueType === PS_VALUE_TYPE.boolean) {
          todo.push(node.operand, AS_CONDITION);
          continue;
        }
      }
      // _compileNode: a shared node is compiled once and then read from its
      // local.
      if (node.shared) {
        if (this._kept.has(node)) continue;
        this._kept.add(node);
      }
      if (node.type === PS_NODE.unary) {
        if (node.op !== TOKEN.not) todo.push(node.operand, AS_VALUE);
        else if (node.valueType === PS_VALUE_TYPE.boolean) todo.push(node.operand, AS_CONDITION);
        else if (node.valueType === PS_VALUE_TYPE.numeric) todo.push(node.operand, AS_VALUE);
        else return false;
      } else if (node.type === PS_NODE.binary) {
        const { op, first, second } = node;
        if (op === TOKEN.bitshift) {
          if (first.type !== PS_NODE.const || !Number.isInteger(first.value)) return false;
          todo.push(second, AS_VALUE);
        } else if (op === TOKEN.mod && first.type === PS_NODE.const) {
          // pdf.js writes a constant divisor into the code itself.
          todo.push(second, AS_VALUE);
        } else if (BITWISE.has(op)) {
          todo.push(first, AS_BITS, second, AS_BITS);
        } else {
          todo.push(first, AS_VALUE, second, AS_VALUE);
        }
      } else if (node.type === PS_NODE.ternary) {
        todo.push(node.otherwise, AS_VALUE, node.then, AS_VALUE, node.cond, AS_CONDITION);
      }
    }
    return true;
  }
}

// The counts of one run of pdf.js's lexer, parser, compile to a tree and
// compile of that tree to WebAssembly over code, the function's code as
// pdf.js reads it, a string of one character for each byte
// (BaseStream.getString), for a function of inputs inputs and outputs
// outputs, half the elements of its /Domain and of its /Range. charges:
// instruction, compare and visit, the steps charged for each instruction
// read, each pair compared and each visit of #markShared, searchedAStep, the
// bytes of a comment's searches that one step pays for, node, the bytes each
// node made counts, and emitSteps and emitBytes, the steps and the bytes for
// each node emitted. most: steps and bytes, just past which the count
// stops. nested: the most blocks one inside another.
//
// It gives read, compared, made, searched, visited and emitted, the six
// counts, steps, the steps they are charged, rounded up, and bytes, the
// bytes. over: whether it stopped past most, or at a number pdf.js's lexer
// never moves on from, for which steps is Infinity. deep: whether it stopped
// at blocks nested deeper than nested. A count that stopped holds what was
// counted up to there.
function compileCount(code, inputs, outputs, { charges, most, nested }) {
  const tally = new Tally(charges, most);
  let end = null;
  try {
    const program = new Parser(new Lexer(code, tally), tally, nested).parse();
    const stack = new PSStackToTree(tally, nested).evaluate(program, inputs);
    new PsWasmCompiler(tally).compile(stack, outputs);
  } catch (error) {
    if (error !== OVER && error !== ENDLESS && error !== DEEP && error !== BAD) throw error;
    end = error;
  }
  const { read, compared, made, searched, visited, emitted, bytes } = tally;
  return { read, compared, made, searched, visited, emitted, steps: end === ENDLESS ? Infinity : Math.ceil(tally.steps), bytes, over: end === OVER || end === ENDLESS, deep: end === DEEP };
}

module.exports = { compileCount };
