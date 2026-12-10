'use strict';

// The stylesheets of the renderer read as text, for the tests that hold what
// their rules say (tokens.test.js and screen-scope.test.js). The page stand-in
// computes no style, so these tests read the rules themselves, and where the
// page draws is for the Windows run (screens-electron.test.js).

const withoutComments = (css) => css.replace(/\/\*[^]*?\*\//g, '');

// The index of the character that closes the bracket opened at `open`, past
// strings, or the text's length when none does.
function closing(text, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [];
  let quote = null;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (pairs[c]) stack.push(pairs[c]);
    else if (c === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return i;
    }
  }
  return text.length;
}

// A list split at its top-level commas, so ":is(#a, #b) .x" stays one selector.
function selectors(list) {
  const out = [];
  let start = 0;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i] === '(' || list[i] === '[' || list[i] === '"' || list[i] === "'") i = closingOf(list, i);
    else if (list[i] === ',') {
      out.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(list.slice(start).trim());
  return out;
}

// The end of a bracket or a string that starts at i.
function closingOf(text, i) {
  if (text[i] === '"' || text[i] === "'") {
    for (let j = i + 1; j < text.length; j += 1) {
      if (text[j] === '\\') j += 1;
      else if (text[j] === text[i]) return j;
    }
    return text.length;
  }
  return closing(text, i);
}

// The specificity of one selector, as [ids, classes, types] (Selectors 4,
// section 17): an id counts in the first place; a class, an attribute and a
// pseudo-class in the second; a type and a pseudo-element in the third. An
// :is(), :not() or :has() counts as its most specific argument, a :where()
// as nothing, and any other pseudo-class with an argument as one pseudo-class,
// its argument not read.
function specificity(selector) {
  const out = [0, 0, 0];
  const ident = (i) => {
    let j = i;
    while (j < selector.length && /[\w-]/.test(selector[j])) j += 1;
    return j;
  };
  let i = 0;
  while (i < selector.length) {
    const c = selector[i];
    if (c === '#') {
      out[0] += 1;
      i = ident(i + 1);
    } else if (c === '.') {
      out[1] += 1;
      i = ident(i + 1);
    } else if (c === '[') {
      out[1] += 1;
      i = closing(selector, i) + 1;
    } else if (c === ':' && selector[i + 1] === ':') {
      out[2] += 1;
      i = ident(i + 2);
      if (selector[i] === '(') i = closing(selector, i) + 1;
    } else if (c === ':') {
      const end = ident(i + 1);
      const name = selector.slice(i + 1, end);
      if (selector[end] === '(') {
        const close = closing(selector, end);
        if (['is', 'not', 'has', 'matches'].includes(name)) {
          const most = selectors(selector.slice(end + 1, close)).map(specificity).sort(compare).at(-1);
          most.forEach((n, k) => {
            out[k] += n;
          });
        } else if (name !== 'where') out[1] += 1;
        i = close + 1;
      } else {
        out[1] += 1;
        i = end;
      }
    } else if (/[A-Za-z]/.test(c)) {
      out[2] += 1;
      i = ident(i);
    } else i += 1;
  }
  return out;
}

// Which of two specificities is greater: below 0 when a is less, 0 when equal.
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// The rules of a stylesheet, read as a browser reads them, in order: each
// { selector, body, at }, where at lists the at-rules the rule lies in, a rule
// inside @media among them, and each frame of an @keyframes as a rule of its
// own. @font-face is a rule whose selector is the at-rule. What the reader
// does not read as a plain rule is in refused, said in words: a statement
// at-rule (such as @layer x; @charset or @import), an at-rule it does not
// know, a rule nested in another, a selector that names the nesting selector
// &, a closing brace that closes no block, and a block that is never closed.
// A browser can apply a rule held in any of those, so a test that judges
// every rule refuses a sheet that holds one.
function parse(css) {
  const text = withoutComments(css);
  const rules = [];
  const refused = [];
  // The statements of a block from `from` to its closing brace, or to the
  // end at the top. Gives the index after the block.
  function block(from, at) {
    let i = from;
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i += 1;
      if (i >= text.length) break;
      if (text[i] === '}' && at.length) return i + 1;
      if (text[i] === '}') {
        refused.push('a closing brace closes no block');
        i += 1;
        continue;
      }
      let j = i;
      while (j < text.length && !'{;}'.includes(text[j])) j = '([\'"'.includes(text[j]) ? closingOf(text, j) + 1 : j + 1;
      const prelude = text.slice(i, j).trim();
      if (text[j] !== '{') {
        refused.push(`"${prelude}" is a statement, which no rule reads`);
        i = text[j] === ';' ? j + 1 : j;
        continue;
      }
      const close = closing(text, j);
      const name = (prelude.match(/^@[\w-]+/) || [''])[0];
      if (name === '@media' || name === '@keyframes') {
        block(j + 1, [...at, prelude]);
      } else if (name && name !== '@font-face') {
        refused.push(`"${prelude}" is an at-rule the reader does not know`);
      } else {
        const body = text.slice(j + 1, close);
        if (text[close] !== '}') refused.push(`"${prelude}" opens a block that is never closed`);
        if (body.replace(/"[^"]*"|'[^']*'/g, '').includes('{')) refused.push(`"${prelude}" holds a rule nested in it`);
        if (selectors(prelude).some((s) => s.replace(/"[^"]*"|'[^']*'/g, '').includes('&'))) refused.push(`"${prelude}" names the nesting selector &`);
        rules.push({ selector: prelude, body, at });
      }
      i = close + 1;
    }
    if (at.length) refused.push(`"${at.at(-1)}" opens a block that is never closed`);
    return i;
  }
  block(0, []);
  return { rules, refused };
}

module.exports = { withoutComments, selectors, specificity, compare, parse };
