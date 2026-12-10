'use strict';

// Which declaration of a property the stylesheets of the renderer give an
// element, as the cascade settles it (build issue 220, fix round 3), for a test of
// what a stylesheet draws on a thing the page stand-in cannot draw. The element
// is named as the chain of elements from the top of the page down to it, each
// { tag, attrs }. The reader keeps to what the renderer's sheets use: type, id,
// class and attribute selectors, :is(), :where() and :not(), the descendant and
// the child combinator, and the pseudo-element ::before or none. It never
// guesses. A state the element is not in at rest (:hover, :focus-visible and
// the like) never matches. A selector that needs what the chain does not say
// (a sibling combinator, :first-child, :has() and so on), and a rule inside an
// at-rule, throws when everything else in it matches the element, so a sheet's
// rule is never passed over without a word.

const { selectors, specificity, compare, parse } = require('./css-read');

// States an element is not in while the page sits at rest.
const AT_REST = new Set(['hover', 'focus', 'focus-visible', 'focus-within', 'active', 'visited', 'target', 'disabled', 'checked', 'indeterminate', 'placeholder-shown']);
// Pseudo-elements and pseudo-classes that need more than a chain says.
const MAYBE = 'maybe';

const IDENT = /^-?[_a-zA-Z][\w-]*/;

// A compound selector as its parts: { parts, pseudo }, where each part is
// { kind, name, value, operator } and pseudo is the pseudo-element or null.
function parseCompound(text) {
  const parts = [];
  let pseudo = null;
  let i = 0;
  const ident = () => {
    const m = IDENT.exec(text.slice(i));
    if (!m) throw new Error(`the cascade reader cannot read "${text}" at ${i}`);
    i += m[0].length;
    return m[0];
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '*') {
      i += 1;
    } else if (c === '#') {
      i += 1;
      parts.push({ kind: 'id', name: ident() });
    } else if (c === '.') {
      i += 1;
      parts.push({ kind: 'class', name: ident() });
    } else if (c === '[') {
      const end = text.indexOf(']', i);
      const inner = text.slice(i + 1, end);
      const m = /^([\w-]+)(?:(=)(?:"([^"]*)"|'([^']*)'|([\w-]+)))?$/.exec(inner.trim());
      if (!m) throw new Error(`the cascade reader cannot read the attribute selector [${inner}]`);
      parts.push({ kind: 'attr', name: m[1], operator: m[2] || null, value: m[3] ?? m[4] ?? m[5] ?? null });
      i = end + 1;
    } else if (c === ':' && text[i + 1] === ':') {
      i += 2;
      pseudo = `::${ident()}`;
    } else if (c === ':') {
      i += 1;
      const name = ident();
      let args = null;
      if (text[i] === '(') {
        let depth = 0;
        let j = i;
        for (; j < text.length; j += 1) {
          if (text[j] === '(') depth += 1;
          else if (text[j] === ')' && !--depth) break;
        }
        args = text.slice(i + 1, j);
        i = j + 1;
      }
      parts.push({ kind: 'pseudo', name, args });
    } else if (/[a-zA-Z]/.test(c)) {
      parts.push({ kind: 'type', name: ident().toLowerCase() });
    } else {
      throw new Error(`the cascade reader cannot read "${text}" at ${i}`);
    }
  }
  return { parts, pseudo };
}

// A complex selector as [{ compound, before }]: before is the combinator that
// joins a compound to the one before it (' ', '>', '+' or '~'), null for the
// first.
function split(selector) {
  const out = [];
  let current = '';
  let pending = null;
  let depth = 0;
  let quote = null;
  const push = () => {
    if (!current) return;
    out.push({ compound: current, before: out.length ? pending || ' ' : null });
    current = '';
    pending = null;
  };
  for (const ch of selector.trim()) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '(' || ch === '[') {
      depth += 1;
      current += ch;
    } else if (ch === ')' || ch === ']') {
      depth -= 1;
      current += ch;
    } else if (depth === 0 && (ch === '>' || ch === '+' || ch === '~')) {
      push();
      pending = ch;
    } else if (depth === 0 && /\s/.test(ch)) {
      push();
    } else current += ch;
  }
  push();
  return out;
}

const both = (a, b) => (a === false || b === false ? false : a === MAYBE || b === MAYBE ? MAYBE : true);
const classesOf = (el) => String((el.attrs || {}).class || '').split(/\s+/).filter(Boolean);

// Whether one compound's parts hold of an element: true, false or MAYBE.
function matchParts(parts, chain, at) {
  const el = chain[at];
  const attrs = el.attrs || {};
  let result = true;
  for (const p of parts) {
    let r;
    if (p.kind === 'type') r = el.tag === p.name;
    else if (p.kind === 'id') r = attrs.id === p.name;
    else if (p.kind === 'class') r = classesOf(el).includes(p.name);
    else if (p.kind === 'attr') r = Object.hasOwn(attrs, p.name) && (p.operator === null || String(attrs[p.name]) === p.value);
    else if (p.name === 'root') r = el.tag === 'html';
    else if (AT_REST.has(p.name)) r = false;
    else if (['is', 'matches', 'where', 'not'].includes(p.name)) {
      const any = selectors(p.args)
        .map((s) => matchComplex(split(s), chain, at))
        .reduce((a, b) => (a === true || b === true ? true : a === MAYBE || b === MAYBE ? MAYBE : false), false);
      r = p.name === 'not' ? (any === MAYBE ? MAYBE : !any) : any;
    } else r = MAYBE;
    result = both(result, r);
  }
  return result;
}

// Whether a complex selector (split into compounds) matches the element at
// chain[at], looking at its ancestors for the compounds before the last.
function matchComplex(compounds, chain, at, upto = compounds.length - 1) {
  const { compound, before } = compounds[upto];
  const here = matchParts(parseCompound(compound).parts, chain, at);
  if (here === false) return false;
  if (before === null) return here;
  if (before === '+' || before === '~') return both(here, MAYBE);
  let best = false;
  const from = before === '>' ? [at - 1] : Array.from({ length: at }, (_, k) => at - 1 - k);
  for (const k of from) {
    if (k < 0) continue;
    const r = matchComplex(compounds, chain, k, upto - 1);
    if (r === true) return here;
    if (r === MAYBE) best = MAYBE;
  }
  return best === false ? false : both(here, best);
}

// The declarations of a rule's body: [property, value, important].
function declarations(body) {
  const out = [];
  let current = '';
  let depth = 0;
  let quote = null;
  const push = () => {
    const at = current.indexOf(':');
    if (at > 0) {
      const value = current.slice(at + 1).trim();
      const important = /!\s*important$/i.test(value);
      out.push([current.slice(0, at).trim().toLowerCase(), value.replace(/\s*!\s*important$/i, ''), important]);
    }
    current = '';
  };
  for (const ch of body) {
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '(') {
      depth += 1;
      current += ch;
    } else if (ch === ')') {
      depth -= 1;
      current += ch;
    } else if (ch === ';' && depth === 0) push();
    else current += ch;
  }
  push();
  return out;
}

// The declaration that wins for the element last in `chain`, among those of
// the properties named (a shorthand and its longhand, such as background and
// background-color, may be named together), for its pseudo-element
// ('::before') or the element itself (null). `sheets` is the text of each
// stylesheet, in the order the page loads them. Gives { property, value,
// selector } or null when no rule sets any of them. It throws on a rule it
// cannot judge (see the top of this file).
function drawn(sheets, chain, properties, pseudo = null) {
  const at = chain.length - 1;
  let best = null;
  let order = 0;
  for (const css of sheets) {
    const { rules, refused } = parse(css);
    if (refused.length) throw new Error(`the cascade reader cannot judge: ${refused.join('; ')}`);
    for (const rule of rules) {
      if (rule.at.some((a) => a.startsWith('@keyframes'))) continue;
      // @font-face is a rule of no element.
      if (rule.selector.startsWith('@')) continue;
      for (const selector of selectors(rule.selector)) {
        const compounds = split(selector);
        if (!compounds.length) continue;
        const ownPseudo = parseCompound(compounds.at(-1).compound).pseudo;
        if (ownPseudo !== pseudo) continue;
        const r = matchComplex(compounds, chain, at);
        if (r === false) continue;
        if (r === MAYBE || rule.at.length) throw new Error(`the cascade reader cannot judge "${selector}"${rule.at.length ? ` in ${rule.at.join(' ')}` : ''} for this element`);
        for (const [property, value, important] of declarations(rule.body)) {
          if (!properties.includes(property)) continue;
          order += 1;
          const candidate = { property, value, selector, important, spec: specificity(selector), order };
          if (!best || candidate.important > best.important || (candidate.important === best.important && (compare(candidate.spec, best.spec) > 0 || (compare(candidate.spec, best.spec) === 0 && candidate.order > best.order)))) best = candidate;
        }
      }
    }
  }
  return best && { property: best.property, value: best.value, selector: best.selector };
}

module.exports = { drawn, split, parseCompound };
