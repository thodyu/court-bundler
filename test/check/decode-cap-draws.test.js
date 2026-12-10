'use strict';

// The page cap's count of what the operators of a content stream repeat
// (build issue 139): each parse of a form beyond the first that its draws make, on a
// page's own content and in a glyph procedure, the draws of nested forms
// multiplied down the chain, a glyph procedure parsed under each of its
// names, and what a parse of a form repeats with it: the fetch of each image
// the form draws, and the load of each font written in the form's own
// dictionary. The files are built here with pdf-lib and read by overCap.

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { PDFName } = require('pdf-lib');
const cap = require('../../engine/check/decode-cap');
const { stream, register, imageOf, frame, setResource, type3Entries, type3, axial, withKept, NOTHING_KEPT, pdfOf, countsExactly, leastBudget, leastCap, shuffled } = require('./page-cap-objects');

// The length of the form that each test lets put a page over.
const SIZE = 2 ** 12;
const spaces = (n) => Buffer.alloc(n, 0x20);
const latin = (text) => Buffer.from(text, 'latin1');
// A form of the bytes given, with the /Resources given or none.
const formOf = (d, bytes, resources = null) => stream(d, bytes, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...(resources ? { Resources: resources } : {}) });
// Sets a page's /Contents to one stream of the bytes given.
const contentOf = (d, page, bytes) => page.node.set(PDFName.of('Contents'), stream(d, bytes));
// The operators that draw the name given so many times.
const draws = (name, times) => latin(`/${name} Do `.repeat(times));
// The steps that one parse beyond the first is charged for a stream of
// length bytes with no filter that pdf.js reads as content: the steps its
// count took, which are the stream's floor, the key set floors of its two
// counts and the search of its bytes for BI, then the read of its bytes,
// and the floor given, which is that of a draw for a parse read for text of
// a stream that shows text or draws a form, and nothing for any other.
const parseOf = (length, floor = 0) => cap.STEPS_A_STREAM + 2 * cap.STEPS_A_KEY_SET + Math.ceil(length * cap.STEPS_A_SOUGHT_BYTE) + floor + Math.ceil(length * cap.STEPS_A_LEXED_BYTE);
// The least budgets of steps that read the pages attach(times) builds, for
// each of the times given. The page's own content is filled to one length,
// so that only what the draws repeat moves the budget.
async function leastOf(several, attach) {
  const length = '/Fm0 Do '.length * Math.max(...several);
  const least = [];
  for (const times of several) least.push(leastBudget(await pdfOf(attach(Buffer.concat([draws('Fm0', times), spaces(length)]).subarray(0, length)))));
  return least;
}

test('build issue 139: a form that a page draws counts its length once for each draw, so a form drawn once counts as it did, and each draw more counts the form once more', async () => {
  for (const times of [1, 2, 3]) {
    const content = draws('Fm0', times);
    const pdf = await pdfOf((d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(SIZE)));
    });
    countsExactly(pdf, content.length + times * SIZE, 1, `${times} draws`);
  }
});

test('build issue 139: a form that no content draws, and an image that a page draws many times, count once', async () => {
  const content = draws('Im0', 3);
  const pdf = await pdfOf((d, res, page) => {
    contentOf(d, page, content);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(SIZE)));
    setResource(d, res, 'XObject', 'Im0', stream(d, spaces(SIZE), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8 }));
  });
  countsExactly(pdf, content.length + 2 * SIZE);
});

test('build issue 139: the draws of a form inside a form multiply down the chain, by the dictionary each is read with, so a form drawn three times by a form drawn twice counts six times, also where the object order is shuffled, and where the inner form is named by the page alone and the outer has no /Resources', async () => {
  const outer = draws('Fm1', 3);
  const content = draws('Fm0', 2);
  const own = (d, res, page) => {
    contentOf(d, page, content);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, outer, { XObject: { Fm1: formOf(d, spaces(SIZE)) } }));
  };
  const inForce = (d, res, page) => {
    contentOf(d, page, content);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, outer));
    setResource(d, res, 'XObject', 'Fm1', formOf(d, spaces(SIZE)));
  };
  const count = content.length + 2 * outer.length + 6 * SIZE;
  countsExactly(await pdfOf(own), count, 1, 'a /Resources of its own');
  countsExactly(await pdfOf(shuffled(own)), count, 1, 'shuffled');
  countsExactly(await pdfOf(inForce), count, 1, 'the dictionary in force');
  countsExactly(await pdfOf(shuffled(inForce)), count, 1, 'the dictionary in force, shuffled');
});

test('build issue 139: a form that two forms each draw once is parsed twice, and one at the foot of a ladder of such pairs once for each way down, with one sum kept for each form', async () => {
  // Each rung holds two forms that each draw both forms of the rung below,
  // so the foot is reached by 2 ** RUNGS ways.
  const RUNGS = 5;
  const pdf = await pdfOf((d, res, page) => {
    let below = [formOf(d, spaces(SIZE))];
    for (let rung = 0; rung < RUNGS; rung++) {
      const names = below.map((_, k) => `B${k}`);
      const xobjects = Object.fromEntries(below.map((form, k) => [names[k], form]));
      below = [0, 1].map(() => formOf(d, latin(names.map((name) => `/${name} Do `).join('')), { XObject: xobjects }));
    }
    contentOf(d, page, draws('Fm0', 1));
    setResource(d, res, 'XObject', 'Fm0', below[0]);
  });
  // The top rung is drawn through one of its two forms. A rung under it of
  // two forms, each drawn by both forms above, doubles the parses of each
  // form: 1, 2, 4 and so on for each form, and the foot rung's one form is
  // drawn by both forms of the rung over it.
  const rung = (k) => (k === 0 ? '/B0 Do '.length : '/B0 Do /B1 Do '.length);
  let count = draws('Fm0', 1).length + rung(RUNGS - 1);
  for (let k = RUNGS - 2, parses = 1; k >= 0; k--, parses *= 2) count += 2 * parses * rung(k);
  count += 2 ** (RUNGS - 1) * SIZE;
  countsExactly(pdf, count);
});

test('build issue 139: a draw that closes a ring of forms is counted to a bound and not refused, since pdf.js gives up such a draw: a form that draws itself counts once for each draw from outside it, and two forms that draw each other count once for each way to each with no form twice', async () => {
  const self = draws('Fm0', 2);
  const one = await pdfOf((d, res, page) => {
    contentOf(d, page, draws('Fm0', 1));
    setResource(d, res, 'XObject', 'Fm0', formOf(d, self));
  });
  countsExactly(one, draws('Fm0', 1).length + self.length, 1, 'a form that draws itself');
  const content = latin('/Fm0 Do /Fm1 Do ');
  const two = await pdfOf((d, res, page) => {
    contentOf(d, page, content);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, draws('Fm1', 1)));
    setResource(d, res, 'XObject', 'Fm1', formOf(d, draws('Fm0', 1)));
  });
  countsExactly(two, content.length + 4 * draws('Fm0', 1).length, 1, 'two forms that draw each other');
});

test("build issue 161: a chain of 3,000 forms, each drawn once by the one before, with no /Resources of their own and all named by the page's dictionary, is read, and each form counts once, since the count of the draws keeps its nodes in maps and adds the parses up in a loop, so the length of a chain takes no stack, in the page's own content and in a glyph procedure", async () => {
  const LINKS = 3000;
  const first = draws('Fm0', 1);
  let length = SIZE;
  for (let i = 1; i < LINKS; i++) length += draws(`Fm${i}`, 1).length;
  // Each form draws the next, and the last holds SIZE bytes of spaces.
  const chain = (d, res) => {
    for (let i = 0; i < LINKS; i++) setResource(d, res, 'XObject', `Fm${i}`, formOf(d, i + 1 < LINKS ? draws(`Fm${i + 1}`, 1) : spaces(SIZE)));
  };
  const own = await pdfOf((d, res, page) => {
    contentOf(d, page, first);
    chain(d, res);
  });
  countsExactly(own, first.length + length, 1, "a page's own content");
  // A font with no /Resources is read with the page's dictionary.
  const glyph = await pdfOf((d, res) => {
    chain(d, res);
    fontWith((e) => ({ a: stream(e, first) }))(d, res);
  });
  withKept(NOTHING_KEPT, () => countsExactly(glyph, first.length + length, 1, 'a glyph procedure'));
});

// Do operators of n names, N0 and on, each named once.
const namesOf = (n) => latin(Array.from({ length: n }, (_, k) => `/N${k} Do `).join(''));

test('build issue 139: a page that draws one form more than a glyph procedure keeps names of, each once, counts each form once, and a form it draws again once more for each Do that names it', async () => {
  const NAMES = cap.MOST_DRAWN + 1;
  const drawing = (content) =>
    pdfOf((d, res, page) => {
      contentOf(d, page, content);
      for (let k = 0; k < NAMES; k++) setResource(d, res, 'XObject', `N${k}`, formOf(d, spaces(8)));
    });
  const once = namesOf(NAMES);
  countsExactly(await drawing(once), once.length + NAMES * 8, 1, 'each form drawn once');
  const again = Buffer.concat([once, draws('N7', 2)]);
  countsExactly(await drawing(again), again.length + (NAMES + 2) * 8, 1, 'one of the forms drawn twice more');
});

test('build issue 139: a content stream read for text that draws as many names as the page cap keeps of one counts each by its name, and one that draws one name more is taken to draw every form of its dictionary as often as it has Do operators', async () => {
  const drawing = (content) =>
    pdfOf((d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(8)));
    });
  // No name is the form's, so by its names the stream draws it never.
  const kept = namesOf(cap.MOST_NAMED);
  countsExactly(await drawing(kept), kept.length + 8, 1, 'as many names as are kept');
  const more = namesOf(cap.MOST_NAMED + 1);
  countsExactly(await drawing(more), more.length + (cap.MOST_NAMED + 1) * 8, 1, 'one name more than are kept');
  assert.ok(cap.MOST_NAMED > cap.MOST_DRAWN, 'a stream read for text keeps more names than a glyph procedure');
});

test('build issue 139: a glyph procedure that draws as many names as the page cap keeps of one draws by its names, and one that draws one name more is taken to draw every form and to fetch every image of its dictionary', async () => {
  // What a font counts whose one glyph procedure holds the operators
  // given, less those operators, with a form and an image in its own
  // /Resources.
  const beside = async (proc) => {
    const pdf = await pdfOf(
      fontWith(
        (d) => ({ a: stream(d, proc) }),
        (d) => ({ XObject: { Fm1: formOf(d, spaces(SIZE)), Im0: imageOf(d, spaces(SIZE / 2)) } }),
      ),
    );
    return withKept(NOTHING_KEPT, () => leastCap(pdf)) - proc.length;
  };
  const neither = await beside(namesOf(1));
  assert.equal(await beside(namesOf(cap.MOST_DRAWN)), neither, 'as many names as are kept, none of them in the dictionary');
  const both = await beside(Buffer.concat([draws('Fm1', cap.MOST_DRAWN + 1), draws('Im0', 1)]));
  assert.ok(both > neither, 'a glyph procedure that draws the form and the image by their names counts more');
  assert.equal(await beside(namesOf(cap.MOST_DRAWN + 1)), both, 'one name more than are kept: the form as often as it has Do operators, and the image');
});

test('build issue 139: a form that a glyph procedure draws keeps as many names as a glyph procedure, and one that draws one name more is taken to draw every form of its dictionary as often as it has Do operators', async () => {
  const proc = draws('Fm0', 1);
  // What the font counts where the form its glyph procedure draws holds
  // the operators given, less those operators.
  const beside = async (inner) => {
    const pdf = await pdfOf(
      fontWith(
        (d) => ({ a: stream(d, proc) }),
        (d) => ({ XObject: { Fm0: formOf(d, inner, { XObject: { Fm1: formOf(d, spaces(SIZE)) } }) } }),
      ),
    );
    return withKept(NOTHING_KEPT, () => leastCap(pdf)) - inner.length;
  };
  const never = await beside(namesOf(1));
  assert.equal(await beside(namesOf(cap.MOST_DRAWN)), never, 'as many names as are kept, none of them in the dictionary');
  const often = await beside(draws('Fm1', cap.MOST_DRAWN + 1));
  assert.ok(often > never, 'a form that draws the inner form by its name counts more');
  assert.equal(await beside(namesOf(cap.MOST_DRAWN + 1)), often, 'one name more than are kept: the inner form as often as it has Do operators');
});

test('build issue 139: each parse of a form beyond the first is charged the steps its count took and the read of its bytes, so the least budget that reads a page rises by the same steps for each draw more of a form that shows no text and draws no form', async () => {
  const least = await leastOf([1, 2, 3], (content) => (d, res, page) => {
    contentOf(d, page, content);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(SIZE)));
  });
  assert.equal(least[1] - least[0], parseOf(SIZE), 'the second draw');
  assert.equal(least[2] - least[1], parseOf(SIZE), 'the third draw');
});

// The operators of a form with a /Resources of its own that names no form
// are read from its second parse on, to tell whether it shows text, so the
// budgets compared below are those of two draws and more.
const DRAW = cap.STEPS_A_DRAW;

test('build issue 139: each parse read for text beyond the first of a form that shows text is charged the floor of a draw too, for each of the four operators that show text, and a form that shows none is charged no floor, also where it draws an image or a name its dictionary does not hold', async () => {
  assert.ok(DRAW > 0, `STEPS_A_DRAW is ${DRAW}`);
  const rises = async (text, resources = () => ({})) => {
    const least = await leastOf([2, 3, 4], (content) => (d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, filled(text, SIZE), resources(d)));
    });
    assert.equal(least[2] - least[1], least[1] - least[0], `${text}: each draw more costs the same`);
    return least[1] - least[0];
  };
  for (const shows of ['(a) Tj', '[(a)] TJ', "(a) '", '1 2 (a) "']) assert.equal(await rises(`BT ${shows} ET`), parseOf(SIZE, DRAW), shows);
  assert.equal(await rises('BT /F0 9 Tf 1 0 0 1 5 5 Tm ET 0 0 5 5 re f'), parseOf(SIZE), 'a form that sets a font and paints a path');
  assert.equal(await rises('/Fm9 Do'), parseOf(SIZE), 'a form that draws a name its dictionary does not hold');
  assert.equal(await rises('/Im0 Do', (d) => ({ XObject: { Im0: imageOf(d, spaces(1), { Width: 1, Height: 1 }) } })), parseOf(SIZE), 'a form that draws an image');
});

test('build issue 139: a form that draws a form is charged the floor of a draw for each parse read for text beyond the first, whatever the two show, and the form it draws is charged by what it shows itself, where the two have a /Resources of their own and where they are read with the dictionary of the page', async () => {
  const INNER = 64;
  for (const [text, floor] of [['0 0 5 5 re f', 0], ['BT (a) Tj ET', DRAW]]) {
    for (const own of [true, false]) {
      const least = await leastOf([2, 3, 4], (content) => (d, res, page) => {
        contentOf(d, page, content);
        const inner = formOf(d, filled(text, INNER), own ? {} : null);
        setResource(d, res, 'XObject', 'Fm0', formOf(d, filled('/Fm1 Do', SIZE), own ? { XObject: { Fm1: inner } } : null));
        if (!own) setResource(d, res, 'XObject', 'Fm1', inner);
      });
      const words = `the form drawn holds ${text}, ${own ? 'each with its own /Resources' : 'both read with the dictionary of the page'}`;
      assert.equal(least[1] - least[0], parseOf(SIZE, DRAW) + parseOf(INNER, floor), `${words}: the third draw`);
      assert.equal(least[2] - least[1], parseOf(SIZE, DRAW) + parseOf(INNER, floor), `${words}: the fourth draw`);
    }
  }
});

test('build issue 139: a form whose operators the page cap cannot read, since its Flate layer is read as other bytes by the two readings of it, is charged the floor of a draw for each parse read for text beyond the first, as a form that shows text is', async () => {
  const { readAhead } = require('../../fixtures/lib/flate-shapes');
  const data = readAhead(latin(' 0 0 5 5 re f'), 1);
  const rise = async (form) => {
    const least = await leastOf([2, 3, 4], (content) => (d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', form(d));
    });
    assert.equal(least[2] - least[1], least[1] - least[0], 'each draw more costs the same');
    return least[1] - least[0];
  };
  const unread = await rise((d) => stream(d, data, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: {}, Filter: 'FlateDecode' }));
  assert.ok(unread > DRAW, `a draw more of a form that offers no bytes costs ${unread} steps, over the floor of a draw`);
  // The same form with its bytes read, which paint a path and show no
  // text, costs less than the floor for each draw more.
  const read = await rise((d) => stream(d, zlib.deflateSync(latin(' 0 0 5 5 re f')), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: {}, Filter: 'FlateDecode' }));
  assert.ok(read < DRAW, `a draw more of the form read costs ${read} steps, under the floor of a draw`);
});

test('build issue 139: the parses of one form that are read for text with two dictionaries count together, so a form of text that the page draws once and that a form with a /Resources of its own draws once is charged one floor of a draw, and one drawn twice by each three', async () => {
  // The form has no /Resources, so it is read with the dictionary of the
  // page where the page draws it, and with that of the second form where
  // that form draws it. The page draws the second form once.
  const attach = (inside, times) => (d, res, page) => {
    const form = formOf(d, filled(inside, 64));
    contentOf(d, page, filled(`/Fm1 Do ${draws('Fm0', times)}`, 64));
    setResource(d, res, 'XObject', 'Fm0', form);
    setResource(d, res, 'XObject', 'Fm1', formOf(d, filled(draws('Fm0', times).toString('latin1'), SIZE), { XObject: { Fm0: form } }));
  };
  // The floors charged: what the form costs with text over what it costs
  // with a path of as many bytes, which is charged none.
  for (const [times, floors] of [[1, 1], [2, 3]]) {
    const [text, path] = [leastBudget(await pdfOf(attach('BT (a) Tj ET', times))), leastBudget(await pdfOf(attach('0 0 5 5 re f', times)))];
    assert.equal(text - path, floors * DRAW, `${times} by each`);
  }
});

test('build issue 139: a parse on the glyph path is charged no floor of a draw, so a form that shows text costs the same steps for each draw more in a glyph procedure as one that shows none, and a form that the page draws too is charged the floor only for its parses read for text beyond the first', async () => {
  const PROC = 256;
  const least = async (text, several, page = 0) => {
    const found = [];
    for (const times of several) {
      const pdf = await pdfOf((d, res, pg) => {
        const form = formOf(d, filled(text, SIZE), {});
        setResource(d, res, 'Font', 'T3', type3(d, { a: stream(d, filled(draws('Fm0', times).toString('latin1'), PROC)) }, { XObject: { Fm0: form } }));
        if (!page) return;
        contentOf(d, pg, filled(draws('Fm0', page).toString('latin1'), 64));
        setResource(d, res, 'XObject', 'Fm0', form);
      });
      found.push(await withKept(NOTHING_KEPT, () => leastBudget(pdf)));
    }
    return found;
  };
  const shown = await least('BT (a) Tj ET', [2, 3, 4]);
  const none = await least('0 0 5 5 re f', [2, 3, 4]);
  risesBy(shown, parseOf(SIZE), 'a form of text drawn in a glyph procedure');
  risesBy(none, parseOf(SIZE), 'a form of a path drawn in a glyph procedure');
  // The page draws the form too. The floors charged are what the form
  // costs with text over what it costs with a path of as many bytes: none
  // for its first parse read for text, and one for each parse more.
  for (const [page, floors] of [[1, 0], [2, 1], [3, 2]]) {
    const [[text], [path]] = [await least('BT (a) Tj ET', [2], page), await least('0 0 5 5 re f', [2], page)];
    assert.equal(text - path, floors * DRAW, `${page} draws by the page beside two in the glyph procedure`);
  }
});

// A Type 3 font whose glyph procedures are given by name, with the
// /Resources given, set as T3 on the page.
const fontWith = (procs, resources) => (d, res) => setResource(d, res, 'Font', 'T3', type3(d, procs(d), resources && resources(d)));

test('build issue 139: a form that a glyph procedure draws counts once for each draw, as one that a page draws does, also where the font has no /Resources and the page names the form', async () => {
  const glyph = draws('Fm0', 3);
  const own = fontWith(
    (d) => ({ a: stream(d, glyph) }),
    (d) => ({ XObject: { Fm0: formOf(d, spaces(SIZE)) } }),
  );
  const lent = (d, res) => {
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(SIZE)));
    fontWith((e) => ({ a: stream(e, glyph) }))(d, res);
  };
  await withKept(NOTHING_KEPT, async () => {
    countsExactly(await pdfOf(own), glyph.length + 3 * SIZE, 1, 'a /Resources of its own');
    countsExactly(await pdfOf(shuffled(own)), glyph.length + 3 * SIZE, 1, 'shuffled');
    countsExactly(await pdfOf(lent), glyph.length + 3 * SIZE, 1, 'the dictionary that lends itself');
  });
});

test('build issue 139: a glyph procedure that /CharProcs names three times counts its length three times, and what it draws once for each name', async () => {
  const glyph = draws('Fm0', 1);
  const named = fontWith(
    (d) => {
      const proc = stream(d, glyph);
      return { a: proc, b: proc, c: proc };
    },
    (d) => ({ XObject: { Fm0: formOf(d, spaces(SIZE)) } }),
  );
  await withKept(NOTHING_KEPT, async () => countsExactly(await pdfOf(named), 3 * glyph.length + 3 * SIZE));
});

test("build issue 139: in a glyph procedure a soft mask's group form is parsed once for each gs that sets it, and a tiling pattern once however often scn paints with it", async () => {
  const glyph = latin('/G0 gs /G0 gs /Pattern cs /P0 scn /P0 scn ');
  const group = (d) => formOf(d, spaces(SIZE));
  const tile = (d) => stream(d, spaces(SIZE / 2), { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: {} });
  const font = fontWith(
    (d) => ({ a: stream(d, glyph) }),
    (d) => ({ ExtGState: { G0: { Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: group(d) } } }, Pattern: { P0: tile(d) } }),
  );
  await withKept(NOTHING_KEPT, async () => countsExactly(await pdfOf(font), glyph.length + 2 * SIZE + SIZE / 2));
});

test('build issue 139: an image that a form draws is fetched once for each parse of the form, however often the form draws it and under however many names, so each stream of the image counts once for each draw of the form, also where the object order is shuffled, and where the page alone names the image and the form has no /Resources', async () => {
  const inner = latin('/Im0 Do /Im0 Do /Im1 Do ');
  // One image under two names, with a soft mask.
  const images = (d) => {
    const image = imageOf(d, spaces(SIZE), { SMask: imageOf(d, spaces(SIZE / 2)) });
    return { Im0: image, Im1: image };
  };
  for (const times of [1, 2, 3]) {
    const content = draws('Fm0', times);
    const own = (d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, inner, { XObject: images(d) }));
    };
    const inForce = (d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, inner));
      for (const [name, image] of Object.entries(images(d))) setResource(d, res, 'XObject', name, image);
    };
    const count = content.length + times * (inner.length + SIZE + SIZE / 2);
    countsExactly(await pdfOf(own), count, 1, `${times} draws, a /Resources of its own`);
    countsExactly(await pdfOf(shuffled(own)), count, 1, `${times} draws, shuffled`);
    countsExactly(await pdfOf(inForce), count, 1, `${times} draws, the dictionary in force`);
  }
});

test('build issue 139: an image that the dictionary of a form names and the form does not draw counts once, however often the form is drawn', async () => {
  const inner = draws('Im0', 1);
  const content = draws('Fm0', 3);
  const pdf = await pdfOf((d, res, page) => {
    contentOf(d, page, content);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, inner, { XObject: { Im0: imageOf(d, spaces(SIZE)), Im1: imageOf(d, spaces(SIZE / 2)) } }));
  });
  countsExactly(pdf, content.length + 3 * (inner.length + SIZE) + SIZE / 2);
});

test('build issue 139: a form read for text that draws more names than a glyph procedure keeps fetches again only the images it names, and one that draws more names than the page cap keeps of it is taken to fetch every image of its dictionary once for each parse', async () => {
  const content = draws('Fm0', 2);
  const drawing = (inner) =>
    pdfOf((d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, inner, { XObject: { Im0: imageOf(d, spaces(SIZE)), Im1: imageOf(d, spaces(SIZE / 2)) } }));
    });
  // The form draws Im0 by its name and Im1 never.
  const named = Buffer.concat([namesOf(cap.MOST_DRAWN), draws('Im0', 1)]);
  countsExactly(await drawing(named), content.length + 2 * (named.length + SIZE) + SIZE / 2, 1, 'one name more than a glyph procedure keeps');
  const more = namesOf(cap.MOST_NAMED + 1);
  countsExactly(await drawing(more), content.length + 2 * (more.length + SIZE + SIZE / 2), 1, 'one name more than are kept');
});

test('build issue 139: each fetch of an image beyond the first is charged the steps of its frame, so the least budget that reads a page rises by the parse of the form and the frame for each draw more of a form that draws an image whose DCT layer pdf.js decodes as it fetches it', async () => {
  const FRAME = frame(64, 64);
  const frameSteps = cap.pdfjsFrames(FRAME).charged * cap.STEPS_A_SAMPLE;
  assert.ok(frameSteps > 0, `the steps of the frame are ${frameSteps}`);
  const inner = draws('Im0', 1);
  // The operators of the form are read from its second parse on, so the
  // budgets compared are those of two draws and more.
  const least = await leastOf([2, 3, 4], (content) => (d, res, page) => {
    contentOf(d, page, content);
    setResource(d, res, 'XObject', 'Fm0', formOf(d, inner, { XObject: { Im0: imageOf(d, FRAME, { Filter: ['DCTDecode', 'FlateDecode'] }) } }));
  });
  assert.equal(least[1] - least[0], parseOf(inner.length) + frameSteps, 'the third draw');
  assert.equal(least[2] - least[1], parseOf(inner.length) + frameSteps, 'the fourth draw');
});

test('build issue 139: an image that a form draws in a glyph procedure counts once for the font, however often the glyph procedure draws the form, since pdf.js keeps an image it built there by its reference', async () => {
  const inner = draws('Im0', 1);
  for (const times of [1, 3]) {
    const glyph = draws('Fm0', times);
    const font = fontWith(
      (d) => ({ a: stream(d, glyph) }),
      (d) => ({ XObject: { Fm0: formOf(d, inner, { XObject: { Im0: imageOf(d, spaces(SIZE)) } }) } }),
    );
    // The image counts as one the page fetches and as one the glyph
    // procedure reads whole, with its decoded size of one pixel.
    const image = 2 * SIZE + 4 * cap.BYTES_AN_IMAGE_BYTE;
    await withKept(NOTHING_KEPT, async () => countsExactly(await pdfOf(font), glyph.length + times * inner.length + image, 1, `${times} draws`));
  }
});

// The entries of a font that is no Type 3 font, with the stream given as
// its /ToUnicode, for a font written where it is named.
const fontEntries = (file) => ({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Test', ToUnicode: file });
// Each way in which the /Resources of a form holds a font with no reference
// between the form and the font.
const WRITTEN = {
  'under /Font': (font) => ({ Font: { F0: font } }),
  "as the first element of a graphics state's /Font": (font) => ({ ExtGState: { G0: { Type: 'ExtGState', Font: [font, 12] } } }),
};
// Each way in which a reference stands between a form and a font that its
// /Resources lead to. pdf.js keeps what a reference names, so it loads
// such a font once.
const BY_REFERENCE = {
  'the /Resources by a reference': (d, font) => register(d, { Font: { F0: font } }),
  'the /Font by a reference': (d, font) => ({ Font: register(d, { F0: font }) }),
  'the font by a reference': (d, font) => ({ Font: { F0: register(d, font) } }),
  'the /ExtGState by a reference': (d, font) => ({ ExtGState: register(d, { G0: { Font: [font, 12] } }) }),
  'the graphics state by a reference': (d, font) => ({ ExtGState: { G0: register(d, { Font: [font, 12] }) } }),
  "the graphics state's /Font by a reference": (d, font) => ({ ExtGState: { G0: { Font: register(d, [font, 12]) } } }),
  "the first element of the graphics state's /Font by a reference": (d, font) => ({ ExtGState: { G0: { Font: [register(d, font), 12] } } }),
};
const FORM = 8;

test("build issue 139: a font written in the own dictionary of a form is loaded once for each parse of the form, so each stream of the font counts once for each draw of the form, under /Font and as the first element of a graphics state's /Font, also where the object order is shuffled", async () => {
  for (const [place, resources] of Object.entries(WRITTEN)) {
    for (const times of [1, 2, 3]) {
      const content = draws('Fm0', times);
      const attach = (d, res, page) => {
        contentOf(d, page, content);
        setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), resources(fontEntries(stream(d, spaces(SIZE))))));
      };
      const count = content.length + times * (FORM + SIZE);
      // With no charge to the sum for the document, which counts each
      // load beyond the first above what the page counts here.
      await withKept(NOTHING_KEPT, async () => {
        countsExactly(await pdfOf(attach), count, 1, `${place}, ${times} draws`);
        countsExactly(await pdfOf(shuffled(attach)), count, 1, `${place}, ${times} draws, shuffled`);
      });
    }
  }
});

test('build issue 139: a font that a form reaches through a reference counts once, however often the form is drawn, for each place a reference can stand in between the form and the font', async () => {
  const content = draws('Fm0', 3);
  for (const [place, resources] of Object.entries(BY_REFERENCE)) {
    const pdf = await pdfOf((d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), resources(d, fontEntries(stream(d, spaces(SIZE))))));
    });
    countsExactly(pdf, content.length + 3 * FORM + SIZE, 1, place);
  }
});

// A page that draws a form so many times, whose own dictionary holds a
// Type 3 font with one glyph procedure that draws a second form twice.
const GLYPH = draws('Fm1', 2);
const written3 = (content) => (d, res, page) => {
  contentOf(d, page, content);
  const font = type3Entries({ a: stream(d, GLYPH) }, { XObject: { Fm1: formOf(d, spaces(SIZE)) } });
  setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), { Font: { T3: font } }));
};

test('build issue 139: a Type 3 font written in the own dictionary of a form is loaded once for each parse of the form, so each of its glyph procedures counts, with what it draws, once for each draw of the form, and once where the form is drawn once or never', async () => {
  for (const times of [0, 1, 2, 3]) {
    const content = times ? draws('Fm0', times) : spaces(4);
    const loads = Math.max(1, times);
    const count = content.length + loads * (FORM + GLYPH.length + 2 * SIZE);
    await withKept(NOTHING_KEPT, async () => {
      countsExactly(await pdfOf(written3(content)), count, 1, `${times} draws`);
      countsExactly(await pdfOf(shuffled(written3(content))), count, 1, `${times} draws, shuffled`);
    });
  }
});

test('build issue 139: what pdf.js keeps of a Type 3 font written in the own dictionary of a form counts to the sum for the document once for each parse of the form, so a document is read at a cap of exactly that many fonts and refused as unreadable at one byte less', async () => {
  // The floor of one font, far above what the page counts.
  const FLOOR = 2 ** 16;
  for (const times of [1, 2, 3]) {
    const pdf = await pdfOf(written3(draws('Fm0', times)));
    withKept({ ...NOTHING_KEPT, font: FLOOR }, () => {
      assert.equal(cap.overCap(pdf, { maxDecoded: times * FLOOR }), 0, `${times} draws, read at a cap of ${times} fonts`);
      assert.throws(() => cap.overCap(pdf, { maxDecoded: times * FLOOR - 1 }), { code: 'UNREADABLE' }, `${times} draws, refused at one byte less`);
    });
  }
});

// The steps that one load beyond the first is charged for a font whose
// streams, each with no filter, have the lengths given: the floor of a
// load, for each stream the steps its count took, which are the stream's
// floor and the key set floor of its one count, and the rate of a load for
// each byte of the streams between them.
const loadOf = (...lengths) => cap.STEPS_A_LOAD + lengths.length * (cap.STEPS_A_STREAM + cap.STEPS_A_KEY_SET) + Math.ceil(lengths.reduce((sum, length) => sum + length, 0) * cap.STEPS_A_LOADED_BYTE);
// A second stream of a font, of a length that is no multiple of the first.
const SECOND = SIZE / 2 + 3;

test('build issue 139: each load of a font beyond the first is charged the floor of a load, the steps that the count of each of its streams took and the rate of a load for each byte of its streams, and each parse of a glyph procedure that a later load makes the read of its bytes and no floor of a draw, so the least budget that reads a page rises by the same steps for each draw more of the form that holds the font', async () => {
  // The operators of the form are read from its second parse on, so the
  // budgets compared are those of two draws and more.
  const plainOf = (font) =>
    leastOf([2, 3, 4], (content) => (d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), { Font: { F0: font(d) } }));
    });
  const plain = await plainOf((d) => fontEntries(stream(d, spaces(SIZE))));
  assert.equal(plain[1] - plain[0], parseOf(FORM) + loadOf(SIZE), 'the third load of a font');
  assert.equal(plain[2] - plain[1], parseOf(FORM) + loadOf(SIZE), 'the fourth load of a font');
  // A font of twice the bytes costs the rate of a load for each byte more.
  const long = await plainOf((d) => fontEntries(stream(d, spaces(2 * SIZE))));
  assert.equal(long[1] - long[0], parseOf(FORM) + loadOf(2 * SIZE), 'the third load of a font of twice the bytes');
  assert.ok(loadOf(2 * SIZE) > loadOf(SIZE), 'a byte of a font costs a load more');
  // The bytes of each stream of the font count.
  const two = await plainOf((d) => ({ ...fontEntries(stream(d, spaces(SIZE))), Encoding: stream(d, spaces(SECOND)) }));
  assert.equal(two[1] - two[0], parseOf(FORM) + loadOf(SIZE, SECOND), 'the third load of a font of two streams');
  // The count of the draws meets the glyph procedure in one round more
  // from the second load on, so the budgets compared are those of two
  // loads and more. The second form is parsed twice more for each load.
  const glyphs = await withKept(NOTHING_KEPT, () => leastOf([2, 3, 4], written3));
  const load = parseOf(FORM) + parseOf(GLYPH.length) + 2 * parseOf(SIZE) + loadOf();
  assert.ok(loadOf() > 0, 'a load has a floor');
  assert.equal(glyphs[1] - glyphs[0], load, 'the third load of a Type 3 font');
  assert.equal(glyphs[2] - glyphs[1], load, 'the fourth load of a Type 3 font');
});

// The least cap that reads pdf with the charges given to the sum for the
// document and no other.
const sumAt = (pdf, charges) => withKept({ ...NOTHING_KEPT, ...charges }, () => leastCap(pdf));
// A charge to the sum far above what a page of these tests counts.
const EACH = 2 ** 16;

test('build issue 139: what pdf.js keeps of a font that is no Type 3 font written in the own dictionary of a form counts to the sum for the document for each load beyond the first, a floor and a count for each byte of its streams that are no font file, and the first load and a font named by a reference count nothing there', async () => {
  const [FIRST, OTHER] = [5, 3];
  for (const times of [1, 2, 3]) {
    const content = draws('Fm0', times);
    const drawn = (font) => (d, res, page) => {
      contentOf(d, page, content);
      setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), { Font: { F0: font(d) } }));
    };
    const pdf = await pdfOf(drawn((d) => ({ ...fontEntries(stream(d, spaces(FIRST))), Encoding: stream(d, spaces(OTHER)) })));
    // What the page counts, which is the least cap where the sum is less.
    const page = content.length + times * (FORM + FIRST + OTHER);
    assert.equal(sumAt(pdf, {}), page, `${times} draws, nothing kept`);
    assert.equal(sumAt(pdf, { load: EACH }), times > 1 ? (times - 1) * EACH : page, `${times} draws, the floor of each load beyond the first`);
    assert.equal(sumAt(pdf, { loadedByte: EACH }), times > 1 ? (times - 1) * (FIRST + OTHER) * EACH : page, `${times} draws, each byte of the streams of each load beyond the first`);
    const named = await pdfOf(drawn((d) => register(d, fontEntries(stream(d, spaces(FIRST))))));
    assert.equal(sumAt(named, { load: EACH, loadedByte: EACH }), content.length + times * FORM + FIRST, `${times} draws, a font named by a reference`);
  }
});

test('build issue 139: what pdf.js keeps of a font file, the stream under /FontFile, /FontFile2 or /FontFile3 of the descriptor of a font written in the own dictionary of a form or of its first descendant, counts to the sum for the document at a rate of its own for each load beyond the first, and the other streams of the font keep theirs', async () => {
  const [FILE, OTHER] = [7, 3];
  const descriptor = (d, key) => ({ Type: 'FontDescriptor', FontName: 'Test', [key]: stream(d, spaces(FILE)) });
  // Each font holds a /ToUnicode of OTHER bytes and one font file of FILE.
  const fonts = {
    'a /FontFile on the descriptor of the font': (d) => ({ ...fontEntries(stream(d, spaces(OTHER))), FontDescriptor: descriptor(d, 'FontFile') }),
    'a /FontFile2 on the descriptor of the font': (d) => ({ ...fontEntries(stream(d, spaces(OTHER))), FontDescriptor: descriptor(d, 'FontFile2') }),
    'a /FontFile3 on the descriptor of the font': (d) => ({ ...fontEntries(stream(d, spaces(OTHER))), FontDescriptor: descriptor(d, 'FontFile3') }),
    'a /FontFile2 on a descriptor named by a reference': (d) => ({ ...fontEntries(stream(d, spaces(OTHER))), FontDescriptor: register(d, descriptor(d, 'FontFile2')) }),
    'a /FontFile2 on the descriptor of the first descendant': (d) => ({ Type: 'Font', Subtype: 'Type0', BaseFont: 'Test', Encoding: 'Identity-H', ToUnicode: stream(d, spaces(OTHER)), DescendantFonts: [{ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'Test', FontDescriptor: descriptor(d, 'FontFile2') }] }),
  };
  for (const [words, font] of Object.entries(fonts)) {
    for (const times of [1, 2, 3]) {
      const content = draws('Fm0', times);
      const drawn = (written) => (d, res, page) => {
        contentOf(d, page, content);
        setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), { Font: { F0: written(d) } }));
      };
      const pdf = await pdfOf(drawn(font));
      // What the page counts, which is the least cap where the sum is less.
      const page = content.length + times * (FORM + FILE + OTHER);
      assert.equal(sumAt(pdf, {}), page, `${words}, ${times} draws, nothing kept`);
      assert.equal(sumAt(pdf, { loadedFileByte: EACH }), times > 1 ? (times - 1) * FILE * EACH : page, `${words}, ${times} draws, each byte of the font file of each load beyond the first`);
      assert.equal(sumAt(pdf, { loadedByte: EACH }), times > 1 ? (times - 1) * OTHER * EACH : page, `${words}, ${times} draws, each byte of the other streams of each load beyond the first`);
      const named = await pdfOf(drawn((d) => register(d, font(d))));
      assert.equal(sumAt(named, { load: EACH, loadedByte: EACH, loadedFileByte: EACH }), content.length + times * FORM + FILE + OTHER, `${words}, ${times} draws, a font named by a reference`);
    }
  }
});

test('build issue 139: what pdf.js keeps of a Type 3 font written in the own dictionary of a form counts to the sum for the document, for each load beyond the first, the factor of a later load times what the first counts, rounded up to a byte', async () => {
  // The floor of one font, far above what the page counts and odd, so
  // that a factor with a half gives a part of a byte.
  const FLOOR = 2 ** 16 + 1;
  for (const times of [1, 2, 3]) {
    const pdf = await pdfOf(written3(draws('Fm0', times)));
    assert.equal(sumAt(pdf, { font: FLOOR, reload: 3 }), FLOOR + (times - 1) * 3 * FLOOR, `${times} draws, three fonts for each later load`);
    assert.equal(sumAt(pdf, { font: FLOOR, reload: 2.5 }), FLOOR + Math.ceil((times - 1) * 2.5 * FLOOR), `${times} draws, two fonts and a half for each later load`);
  }
});

// A document of one page for each element of drawn, which says how many
// times that page draws the one form that all the pages name, with the
// /Resources that resources(d) gives. Each page has a content stream of its
// own, filled to the same length.
const LONGEST = 3;
const pagesOf = (drawn, resources) => {
  let form;
  return pdfOf(
    ...drawn.map((times) => (d, res, page) => {
      contentOf(d, page, filled('/Fm0 Do '.repeat(times), '/Fm0 Do '.length * LONGEST));
      setResource(d, res, 'XObject', 'Fm0', (form ||= formOf(d, spaces(FORM), resources(d))));
    }),
  );
};
const PAGE = '/Fm0 Do '.length * LONGEST;

test('build issue 139: a font written in the own dictionary of a form is loaded once more by each later page that parses the form, so on such a page each parse of the form counts the streams of the font once more and is charged a load, the first too, and the sum for the document counts each, where the first page to parse the form counts as a page alone does', async () => {
  const written = (d) => ({ Font: { F0: fontEntries(stream(d, spaces(SIZE))) } });
  // The second page counts the form, the font as the walk counts it once a
  // page, and the font once more for its one load.
  await withKept(NOTHING_KEPT, async () => {
    countsExactly(await pagesOf([1, 1], written), PAGE + FORM + 2 * SIZE, 2, 'the second page to draw the form');
    countsExactly(await pagesOf([1, 0, 1], written), PAGE + FORM + 2 * SIZE, 3, 'the third page, where the second draws no form');
    countsExactly(await pagesOf([1, 2], written), PAGE + 2 * FORM + 3 * SIZE, 2, 'two draws on the second page');
    // A page that names the form and does not draw it loads nothing, and
    // the first page that draws it makes the first load.
    countsExactly(await pagesOf([0, 1], written), PAGE + FORM + SIZE, 1, 'the first page to draw the form, after one that names it');
  });
  for (const [drawn, loads] of [
    [[1, 1], 1],
    [[1, 1, 1], 2],
    [[1, 0, 1], 1],
    [[1, 2], 2],
    [[2, 1], 2],
    [[0, 1], 0],
    [[0, 2, 0, 1], 2],
  ]) {
    const pdf = await pagesOf(drawn, written);
    assert.equal(sumAt(pdf, { load: EACH }), loads ? loads * EACH : sumAt(pdf, {}), `pages that draw the form ${drawn.join(', ')} times, the loads kept`);
  }
  // Against the same pages with the font named by a reference, which
  // pdf.js loads once for the document, each later page costs one load.
  const named = (d) => ({ Font: { F0: register(d, fontEntries(stream(d, spaces(SIZE)))) } });
  for (const drawn of [[1, 1], [1, 1, 1], [1, 0, 1]]) {
    const loads = drawn.filter(Boolean).length - 1;
    assert.equal(leastBudget(await pagesOf(drawn, written)) - leastBudget(await pagesOf(drawn, named)), loads * loadOf(SIZE), `pages that draw the form ${drawn.join(', ')} times, the steps of the later loads`);
  }
});

test('build issue 139: a Type 3 font written in the own dictionary of a form is loaded once more by each later page that parses the form, so each of its glyph procedures counts once more there, with what it draws, and what pdf.js keeps of the font counts to the sum for the document once more by the factor of a later load', async () => {
  const written = (d) => ({ Font: { T3: type3Entries({ a: stream(d, GLYPH) }, { XObject: { Fm1: formOf(d, spaces(SIZE)) } }) } });
  // The glyph procedure and the two draws of the second form: once as the
  // walk counts the font on each page, and once more for the load.
  const loaded = GLYPH.length + 2 * SIZE;
  await withKept(NOTHING_KEPT, async () => {
    countsExactly(await pagesOf([1, 1], written), PAGE + FORM + 2 * loaded, 2, 'the second page to draw the form');
    countsExactly(await pagesOf([0, 1], written), PAGE + FORM + loaded, 1, 'the first page to draw the form, after one that names it');
  });
  const FLOOR = 2 ** 20;
  for (const [drawn, loads] of [
    [[1, 1], 1],
    [[1, 1, 1], 2],
    [[1, 0, 1], 1],
  ]) {
    assert.equal(sumAt(await pagesOf(drawn, written), { font: FLOOR, reload: 3 }), FLOOR + loads * 3 * FLOOR, `pages that draw the form ${drawn.join(', ')} times, the fonts kept`);
  }
  // The first page to draw the form, after one that names it, makes the
  // first load, which the first page counted. It must leave room for that
  // font beside its own count.
  assert.equal(sumAt(await pagesOf([0, 1], written), { font: FLOOR, reload: 3 }), FLOOR + PAGE + FORM + loaded, 'a page that names the form and one that draws it, the one font kept');
});

// The glyph path: what the operators of a glyph procedure, and of each
// stream it reaches, make pdf.js parse again.

// An Indexed colour space whose lookup is a stream of SIZE bytes, which
// each parse of the colour space decodes.
const indexed = (d) => ['Indexed', 'DeviceRGB', 255, stream(d, spaces(SIZE))];
const LOOKUP = SIZE * cap.BYTES_A_PARSED_BYTE;
// The text given, filled with spaces to length bytes, so that the length of
// a glyph procedure does not move with what it paints.
const filled = (text, length) => Buffer.concat([latin(text), spaces(length)]).subarray(0, length);
// The least caps that read the pages attach(k) builds for each k given.
async function capsOf(several, attach) {
  const caps = [];
  for (const k of several) caps.push(leastCap(await pdfOf(attach(k))));
  return caps;
}
// Asserts that each of the counts given is step more than the one before.
function risesBy(counts, step, words) {
  for (let k = 1; k < counts.length; k++) assert.equal(counts[k] - counts[k - 1], step, `${words}: from ${k - 1} to ${k}`);
}

test('build issue 139: what the /Resources of a form hold is parsed once for each parse of the form in a glyph procedure, so a colour space there counts once for each draw, one in the dictionary in force counts once for the glyph procedure and once for each draw of a form with no /Resources, and one that a glyph procedure of three names is read with counts three times', async () => {
  await withKept(NOTHING_KEPT, async () => {
    for (const times of [1, 2, 3]) {
      const glyph = draws('Fm0', times);
      const own = fontWith(
        (d) => ({ a: stream(d, glyph) }),
        (d) => ({ XObject: { Fm0: formOf(d, spaces(FORM), { ColorSpace: { CS0: indexed(d) } }) } }),
      );
      countsExactly(await pdfOf(own), glyph.length + times * (FORM + LOOKUP), 1, `${times} draws, a /Resources of its own`);
      countsExactly(await pdfOf(shuffled(own)), glyph.length + times * (FORM + LOOKUP), 1, `${times} draws, shuffled`);
      const inForce = fontWith(
        (d) => ({ a: stream(d, glyph) }),
        (d) => ({ ColorSpace: { CS0: indexed(d) }, XObject: { Fm0: formOf(d, spaces(FORM)) } }),
      );
      countsExactly(await pdfOf(inForce), glyph.length + times * FORM + (1 + times) * LOOKUP, 1, `${times} draws, the dictionary in force`);
    }
    const named = fontWith(
      (d) => {
        const proc = stream(d, spaces(FORM));
        return { a: proc, b: proc, c: proc };
      },
      (d) => ({ ColorSpace: { CS0: indexed(d) } }),
    );
    countsExactly(await pdfOf(named), 3 * FORM + 3 * LOOKUP, 1, 'three names');
  });
});

// A function based shading with no function, whose grid has 4 points.
const GRID = 4 * cap.BYTES_A_POINT;
const gridEntries = { ShadingType: 1, ColorSpace: 'DeviceGray' };

test('build issue 139: in a glyph procedure a shading that is a stream is parsed at each sh that paints it and at each scn of a pattern that holds it, and so is a shading written in a pattern that is a stream, so each counts once for each operator, and a shading that is a dictionary painted three times counts once', async () => {
  await withKept(NOTHING_KEPT, async () => {
    for (const k of [1, 2, 3]) {
      const painted = latin('/Sh0 sh '.repeat(k));
      const direct = fontWith(
        (d) => ({ a: stream(d, painted) }),
        (d) => ({ Shading: { Sh0: stream(d, spaces(SIZE), gridEntries) } }),
      );
      countsExactly(await pdfOf(direct), painted.length + SIZE + k * GRID, 1, `${k} sh of a stream`);
      const pattern = latin(`/Pattern cs ${'/P0 scn '.repeat(k)}`);
      const through = fontWith(
        (d) => ({ a: stream(d, pattern) }),
        (d) => ({ Pattern: { P0: { PatternType: 2, Shading: stream(d, spaces(SIZE), gridEntries) } } }),
      );
      countsExactly(await pdfOf(through), pattern.length + SIZE + k * GRID, 1, `${k} scn of a pattern that holds a stream`);
      const written = fontWith(
        (d) => ({ a: stream(d, pattern) }),
        (d) => ({ Pattern: { P0: stream(d, spaces(FORM), { PatternType: 2, Shading: gridEntries }) } }),
      );
      // The pattern is itself a content stream that pdf.js reads with the
      // font's dictionary, so that parse counts what the dictionary holds,
      // the shading among it, once more.
      countsExactly(await pdfOf(written), pattern.length + FORM + (k + 1) * GRID, 1, `${k} scn of a pattern stream that holds a dictionary`);
    }
    const painted = latin('/Sh0 sh '.repeat(3));
    const kept = fontWith(
      (d) => ({ a: stream(d, painted) }),
      (d) => ({ Shading: { Sh0: register(d, gridEntries) } }),
    );
    countsExactly(await pdfOf(kept), painted.length + GRID, 1, 'three sh of a dictionary');
  });
});

// An axial shading over an exponential function written in it.
const EXPONENTIAL = { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 };
const LONG = 256;

test('build issue 139: each sh of an axial shading in a glyph procedure, and each scn of a pattern that holds one, counts and is charged its samples, the first too, and one that only the own content of a page paints is charged none', async () => {
  assert.ok(cap.STEPS_A_SHADING_SAMPLE > 0 && cap.BYTES_A_SHADING_SAMPLE > 0, 'the page cap holds a charge for a sample');
  const bytes = cap.AXIAL_SAMPLES * cap.BYTES_A_SHADING_SAMPLE;
  const steps = cap.AXIAL_SAMPLES * cap.STEPS_A_SHADING_SAMPLE;
  const ways = {
    sh: [(k) => '/Sh0 sh '.repeat(k), (d) => ({ Shading: { Sh0: axial(d, EXPONENTIAL) } })],
    scn: [(k) => `/Pattern cs ${'/P0 scn '.repeat(k)}`, (d) => ({ Pattern: { P0: { PatternType: 2, Shading: axial(d, EXPONENTIAL) } } })],
  };
  await withKept(NOTHING_KEPT, async () => {
    for (const [way, [paints, resources]] of Object.entries(ways)) {
      const attach = (k) => fontWith((d) => ({ a: stream(d, filled(paints(k), LONG)) }), resources);
      risesBy(await capsOf([0, 1, 2, 3], attach), bytes, `the bytes of ${way}`);
      // The first paint also reads the name, so the budgets compared are
      // those of one paint and more.
      const least = [];
      for (const k of [1, 2, 3]) least.push(leastBudget(await pdfOf(attach(k))));
      risesBy(least, steps, `the steps of ${way}`);
    }
  });
  const own = (k) => (d, res, page) => {
    contentOf(d, page, filled('/Sh0 sh '.repeat(k), LONG));
    setResource(d, res, 'Shading', 'Sh0', axial(d, EXPONENTIAL));
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM)));
  };
  risesBy(await capsOf([0, 3], own), 0, "a page's own content");
});

// A free-form mesh of a few vertices.
const meshOf = (d) => stream(d, Buffer.alloc(30, 1), { ShadingType: 4, ColorSpace: 'DeviceGray', BitsPerCoordinate: 8, BitsPerComponent: 8, BitsPerFlag: 8, Decode: [0, 10, 0, 10, 0, 1] });

test("build issue 139: a mesh that a glyph procedure paints is parsed at each sh, so in a Type 3 font's own /Resources, where it counted once whether painted or not, each sh after the first counts it once more, and in a dictionary that only lends itself to a font, where it counted nothing, each sh counts it", async () => {
  await withKept(NOTHING_KEPT, async () => {
    const own = await capsOf([0, 1, 2, 3], (k) =>
      fontWith(
        (d) => ({ a: stream(d, filled('/Sh0 sh '.repeat(k), LONG)) }),
        (d) => ({ Shading: { Sh0: meshOf(d) } }),
      ),
    );
    const mesh = own[2] - own[1];
    assert.ok(mesh > 30, `one parse of the mesh counts ${mesh}`);
    assert.equal(own[1], own[0], 'the first sh, in a /Resources of its own');
    assert.equal(own[3] - own[2], mesh, 'the third sh, in a /Resources of its own');
    const lent = await capsOf([0, 1, 2, 3], (k) => (d, res) => {
      setResource(d, res, 'Shading', 'Sh0', meshOf(d));
      fontWith((e) => ({ a: stream(e, filled('/Sh0 sh '.repeat(k), LONG)) }))(d, res);
    });
    risesBy(lent, mesh, 'in a dictionary that lends itself');
  });
});

// A document of n pages, each built by attach, so that each page sets a
// Type 3 font of its own.
const copiesOf = (n, attach) => pdfOf(...Array.from({ length: n }, () => attach));

test('build issue 139: what pdf.js keeps of a shading that a parse beyond the first on the glyph path paints counts to the sum for the document, on each page whose Type 3 font has no /Resources of its own: a shading of the dictionary a form drawn again is read with, a shading stream painted by each sh after the first, and a mesh painted by each sh', async () => {
  const PAGES = 40;
  const grid = 4 * cap.BYTES_A_KEPT_POINT;
  // The least caps of a document of PAGES pages, and of one page, built by
  // attach(k) for k of 1 to 3. On many pages the cap that reads the last
  // page is what the pages before it kept for the document and that page's
  // own count between them, so each rise there is the rise of one page and
  // what each of the others keeps more.
  const both = async (attach) => {
    const many = [];
    const one = [];
    for (const k of [1, 2, 3]) {
      many.push(leastCap(await copiesOf(PAGES, attach(k))));
      one.push(leastCap(await pdfOf(attach(k))));
    }
    return { many, one };
  };
  // The dictionary that lends itself to the font, with the entries given,
  // and the font's one glyph procedure of the operators given.
  const lent = (operators, entries) => (d, res) => {
    for (const [key, name, value] of entries(d)) setResource(d, res, key, name, value);
    fontWith((e) => ({ a: stream(e, filled(operators, LONG)) }))(d, res);
  };
  await withKept(NOTHING_KEPT, async () => {
    const drawn = await both((k) => lent('/Fm0 Do '.repeat(k), (d) => [['Shading', 'Sh0', register(d, gridEntries)], ['XObject', 'Fm0', formOf(d, spaces(FORM))]]));
    const page = drawn.one[1] - drawn.one[0];
    risesBy(drawn.one, page, 'a form drawn again, on one page');
    risesBy(drawn.many, (PAGES - 1) * grid + page, 'a shading of the dictionary a form drawn again is read with, on many pages');
    const painted = await both((k) => lent('/Sh0 sh '.repeat(k), (d) => [['Shading', 'Sh0', stream(d, spaces(SIZE), gridEntries)]]));
    risesBy(painted.one, GRID, 'a shading stream painted again, on one page');
    risesBy(painted.many, (PAGES - 1) * grid + GRID, 'a shading stream painted again, on many pages');
    const meshed = await both((k) => lent('/Sh0 sh '.repeat(k), (d) => [['Shading', 'Sh0', meshOf(d)]]));
    const mesh = meshed.one[1] - meshed.one[0];
    risesBy(meshed.one, mesh, 'a mesh painted again, on one page');
    // What each other page keeps more, in points of the mesh.
    const points = (meshed.many[1] - meshed.many[0] - mesh) / ((PAGES - 1) * cap.BYTES_A_KEPT_POINT);
    assert.ok(Number.isInteger(points) && points > 0 && points * cap.BYTES_A_VERTEX < mesh, `each other page keeps ${points} points of the mesh more`);
    risesBy(meshed.many, (PAGES - 1) * points * cap.BYTES_A_KEPT_POINT + mesh, 'a mesh painted again, on many pages');
  });
});

// A colour space written in the content: an Indexed one over a Separation
// with its tint transform written there.
const SPACE = '[/Indexed [/Separation /A /DeviceGray << /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >>] 255 <00>]';

test('build issue 139: a colour space array written in a glyph procedure is parsed at each cs and each CS that sets it, so each counts it once, and one in the own content of a page counts nothing', async () => {
  await withKept(NOTHING_KEPT, async () => {
    for (const op of ['cs', 'CS']) {
      const caps = await capsOf([0, 1, 2, 3], (k) => fontWith((d) => ({ a: stream(d, filled(`${SPACE} ${op} `.repeat(k), 4 * LONG)) })));
      assert.ok(caps[1] - caps[0] >= cap.PALETTE_ENTRIES, `one ${op} counts ${caps[1] - caps[0]}`);
      risesBy(caps, caps[1] - caps[0], op);
    }
  });
  const own = (k) => (d, res, page) => {
    contentOf(d, page, filled(`${SPACE} cs `.repeat(k), 4 * LONG));
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM)));
  };
  risesBy(await capsOf([0, 3], own), 0, "a page's own content");
});

test('build issue 139: a colour space array written in a glyph procedure that holds a reference, at any depth and where a later operator takes it, or a value the lexer passed over, is refused as unreadable, in a form the glyph procedure draws too, and is read in the own content of a page', async () => {
  const arrays = {
    'a reference': '[/ICCBased 5 0 R] cs',
    'a reference under CS': '[/ICCBased 5 0 R] CS',
    'a reference in a dictionary inside it': '[/Separation /A /DeviceGray << /FunctionType 3 /Functions 7 0 R >>] cs',
    'a reference in an array that a later operator leaves to cs': '[/ICCBased 5 0 R] 1 0 0 rg cs',
    'more values than the lexer builds': `[/Indexed /DeviceGray 255 [${'0 '.repeat(2000)}]] cs`,
  };
  for (const [words, text] of Object.entries(arrays)) {
    const glyph = await pdfOf(fontWith((d) => ({ a: stream(d, latin(`${text} `)) })));
    assert.throws(() => cap.overCap(glyph), { code: 'UNREADABLE' }, `${words}, in a glyph procedure`);
    const drawn = await pdfOf(
      fontWith(
        (d) => ({ a: stream(d, draws('Fm0', 1)) }),
        (d) => ({ XObject: { Fm0: formOf(d, latin(`${text} `)) } }),
      ),
    );
    assert.throws(() => cap.overCap(drawn), { code: 'UNREADABLE' }, `${words}, in a form a glyph procedure draws`);
    const own = await pdfOf((d, res, page) => {
      contentOf(d, page, latin(`${text} `));
      setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM)));
    });
    assert.equal(cap.overCap(own), 0, `${words}, in a page's own content`);
  }
  const whole = await pdfOf(fontWith((d) => ({ a: stream(d, latin('[/Indexed /DeviceGray 1 <0001>] cs /CS0 cs ')) })));
  assert.equal(cap.overCap(whole), 0, 'an array with no reference, and a name');
});

// An inline image of 8 by 8 with no filter, whose decoded size is 256 bytes.
const INLINE = Buffer.concat([latin('q BI /W 8 /H 8 /CS /G /BPC 8 ID '), Buffer.alloc(64), latin('\nEI Q\n')]);
const SIZED = 8 * 8 * 4;

test('build issue 139: an inline image in a form that a glyph procedure draws is built at each parse of the form, so its decoded size counts to the page once for each draw, and to the sum for the document once for each', async () => {
  for (const times of [1, 2, 3]) {
    const glyph = draws('Fm0', times);
    const font = fontWith(
      (d) => ({ a: stream(d, glyph) }),
      (d) => ({ XObject: { Fm0: formOf(d, INLINE) } }),
    );
    await withKept(NOTHING_KEPT, async () => countsExactly(await pdfOf(font), glyph.length + times * (INLINE.length + SIZED * cap.BYTES_AN_IMAGE_BYTE), 1, `${times} draws`));
    // A charge for a kept byte of an image far above what the page counts.
    const EACH = 2 ** 10;
    const pdf = await pdfOf(font);
    withKept({ ...NOTHING_KEPT, imageByte: EACH }, () => {
      assert.equal(cap.overCap(pdf, { maxDecoded: times * SIZED * EACH }), 0, `${times} draws, read at a cap of ${times} images`);
      assert.throws(() => cap.overCap(pdf, { maxDecoded: times * SIZED * EACH - 1 }), { code: 'UNREADABLE' }, `${times} draws, refused at one byte less`);
    });
  }
});

test('build issue 139: what pdf.js keeps of a stream that a glyph procedure reaches counts to the sum for the document for each parse of the stream, the first too: each operator, each operand and each byte of a string of a form it draws, of a tiling pattern it paints with and of the group form of a soft mask it sets, once for each font that reaches the stream', async () => {
  // Three operators, one operand and a string of five bytes as written.
  const reached = latin('q (abc) Tj Q ');
  const [OPERATORS, OPERANDS, SHOWN] = [3, 1, 5];
  const tile =(d) => stream(d, reached, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: {} });
  // Each way to the stream: the glyph procedure, how many operators and
  // operands it holds itself for times parses, and the /Resources.
  const ways = {
    'a form': [(times) => '/Fm0 Do '.repeat(times), (times) => [times, times], (d) => ({ XObject: { Fm0: formOf(d, reached) } })],
    'a tiling pattern': [() => '/Pattern cs /P0 scn ', () => [2, 2], (d) => ({ Pattern: { P0: tile(d) } })],
    'a group form': [(times) => '/G0 gs '.repeat(times), (times) => [times, times], (d) => ({ ExtGState: { G0: { Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: formOf(d, reached) } } } })],
  };
  for (const [way, [glyph, own, resources]] of Object.entries(ways)) {
    for (const times of way === 'a tiling pattern' ? [1] : [1, 2, 3]) {
      const pdf = await pdfOf(fontWith((d) => ({ a: stream(d, latin(glyph(times))) }), resources));
      const [operators, operands] = own(times);
      assert.equal(sumAt(pdf, { operator: EACH }), (operators + times * OPERATORS) * EACH, `${way}, ${times} parses, the operators`);
      assert.equal(sumAt(pdf, { operand: EACH }), (operands + times * OPERANDS) * EACH, `${way}, ${times} parses, the operands`);
      assert.equal(sumAt(pdf, { shownByte: EACH }), times * SHOWN * EACH, `${way}, ${times} parses, the bytes of a string`);
    }
  }
  // Two fonts that each draw the one form once.
  let form;
  const two = await pdfOf((d, res) => {
    form = formOf(d, reached);
    for (const name of ['T3', 'T4']) setResource(d, res, 'Font', name, type3(d, { a: stream(d, draws('Fm0', 1)) }, { XObject: { Fm0: form } }));
  });
  assert.equal(sumAt(two, { operator: EACH }), 2 * (1 + OPERATORS) * EACH, 'two fonts');
  // One font that two pages set is kept once. The second page must leave
  // room for it beside its own count, the glyph procedure and the form
  // twice.
  let font;
  const set = (d, res) => setResource(d, res, 'Font', 'T3', (font ||= type3(d, { a: stream(d, draws('Fm0', 2)) }, { XObject: { Fm0: formOf(d, reached) } })));
  assert.equal(sumAt(await pdfOf(set, set), { operator: EACH }), (2 + 2 * OPERATORS) * EACH + draws('Fm0', 2).length + 2 * reached.length, 'one font on two pages');
});

// A tiling pattern of the bytes given, with any entry of more beside its
// own.
const tileOf = (d, bytes, more = {}) => stream(d, bytes, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, ...more });
// The group form of a soft mask that the graphics state /G0 sets.
const masked = (group) => ({ ExtGState: { G0: { Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: group } } } });
const GROUP = { Type: 'Group', S: 'Transparency' };

test('build issue 139: each parse on the glyph path of a form that a Do draws, and of the group form of a soft mask that a gs sets, counts what pdf.js keeps of a draw to the sum for the document, for the font whose glyph procedure leads to it, and a tiling pattern, a form that only the own content of a page draws and a glyph procedure itself count none', async () => {
  // What the page counts where nothing is kept, which is then the least cap.
  const none = async (font, words) => assert.equal(sumAt(await pdfOf(font), { draw: EACH }), sumAt(await pdfOf(font), {}), words);
  for (const times of [1, 2, 3]) {
    const drawn = fontWith(
      (d) => ({ a: stream(d, draws('Fm0', times)) }),
      (d) => ({ XObject: { Fm0: formOf(d, spaces(FORM)) } }),
    );
    assert.equal(sumAt(await pdfOf(drawn), { draw: EACH }), times * EACH, `a form drawn ${times} times`);
    const set = fontWith(
      (d) => ({ a: stream(d, latin('/G0 gs '.repeat(times))) }),
      (d) => masked(formOf(d, spaces(FORM))),
    );
    assert.equal(sumAt(await pdfOf(set), { draw: EACH }), times * EACH, `a group form set ${times} times`);
    // The form drawn draws a second form three times.
    const nested = fontWith(
      (d) => ({ a: stream(d, draws('Fm0', times)) }),
      (d) => ({ XObject: { Fm0: formOf(d, draws('Fm1', 3), { XObject: { Fm1: formOf(d, spaces(FORM)) } }) } }),
    );
    assert.equal(sumAt(await pdfOf(nested), { draw: EACH }), (times + 3 * times) * EACH, `a form drawn ${times} times that draws a form three times`);
  }
  await none(
    fontWith(
      (d) => ({ a: stream(d, latin('/Pattern cs /P0 scn /P0 scn ')) }),
      (d) => ({ Pattern: { P0: tileOf(d, spaces(FORM), { Resources: {} }) } }),
    ),
    'a tiling pattern',
  );
  await none(
    fontWith(() => ({}), null),
    'a font with no glyph procedure',
  );
  await none(
    fontWith((d) => ({ a: stream(d, spaces(FORM)), b: stream(d, spaces(FORM)) }), null),
    'two glyph procedures that draw nothing',
  );
  await none((d, res, page) => {
    contentOf(d, page, draws('Fm0', 3));
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM)));
  }, "a form that a page's own content draws");
  // One stream with no /Resources that a glyph procedure draws twice as a
  // form and paints with as a pattern is one node of the count, with three
  // parses, of which the two by a Do count.
  const both = fontWith(
    (d) => ({ a: stream(d, latin('/Pattern cs /P0 scn /Fm0 Do /Fm0 Do ')) }),
    (d) => {
      const shared = tileOf(d, spaces(FORM), { Subtype: 'Form' });
      return { Pattern: { P0: shared }, XObject: { Fm0: shared } };
    },
  );
  assert.equal(sumAt(await pdfOf(both), { draw: EACH }), 2 * EACH, 'a stream drawn twice as a form and painted with as a pattern');
  // Two fonts that each draw the one form: each keeps its own draws.
  let form;
  const two = await pdfOf((d, res) => {
    form = formOf(d, spaces(FORM));
    for (const [name, times] of [
      ['T3', 1],
      ['T4', 2],
    ]) {
      setResource(d, res, 'Font', name, type3(d, { a: stream(d, draws('Fm0', times)) }, { XObject: { Fm0: form } }));
    }
  });
  assert.equal(sumAt(two, { draw: EACH }), 3 * EACH, 'two fonts that draw one form once and twice');
});

test('build issue 139: a parse on the glyph path of a form with a /Group counts what pdf.js keeps of a group more to the sum for the document, where the /Group is a dictionary written in the form or named there by a reference, and not where it is a null, a reference to a null or no dictionary, nor for a form that only the own content of a page draws', async () => {
  // Each way a form holds its /Group, with whether pdf.js is handed a
  // dictionary there.
  const ways = {
    'a dictionary written in the form': [() => GROUP, true],
    'a dictionary by a reference': [(d) => register(d, GROUP), true],
    'a null': [() => null, false],
    'a reference to a null': [(d) => register(d, null), false],
    'a name': [() => 'Transparency', false],
    'no /Group': [() => undefined, false],
  };
  for (const [way, [group, counts]] of Object.entries(ways)) {
    for (const times of [1, 2]) {
      const grouped = (d) => {
        const value = group(d);
        return stream(d, spaces(FORM), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...(value === undefined ? {} : { Group: value }) });
      };
      const drawn = fontWith(
        (d) => ({ a: stream(d, draws('Fm0', times)) }),
        (d) => ({ XObject: { Fm0: grouped(d) } }),
      );
      const pdf = await pdfOf(drawn);
      assert.equal(sumAt(pdf, { group: EACH }), counts ? times * EACH : sumAt(pdf, {}), `${way}, a form drawn ${times} times`);
      const set = await pdfOf(
        fontWith(
          (d) => ({ a: stream(d, latin('/G0 gs '.repeat(times))) }),
          (d) => masked(grouped(d)),
        ),
      );
      assert.equal(sumAt(set, { group: EACH }), counts ? times * EACH : sumAt(set, {}), `${way}, a group form set ${times} times`);
    }
  }
  // A draw and a group count apart.
  const drawn = await pdfOf(
    fontWith(
      (d) => ({ a: stream(d, draws('Fm0', 2)) }),
      (d) => ({ XObject: { Fm0: stream(d, spaces(FORM), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Group: GROUP }) } }),
    ),
  );
  assert.equal(sumAt(drawn, { draw: EACH, group: 3 * EACH }), 2 * (EACH + 3 * EACH), 'a draw and a group between them');
  const own = await pdfOf((d, res, page) => {
    contentOf(d, page, draws('Fm0', 3));
    setResource(d, res, 'XObject', 'Fm0', stream(d, spaces(FORM), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Group: GROUP }));
  });
  assert.equal(sumAt(own, { draw: EACH, group: EACH }), sumAt(own, {}), "a form with a /Group that a page's own content draws");
});

// A form of FORM bytes with a /Resources of its own that holds nothing,
// whose /Group is the one given, or a dictionary written in the form with
// the /CS given.
const groupedBy = (group) => (d) => stream(d, spaces(FORM), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: {}, Group: group(d) });
const csOf = (cs) => (d) => ({ ...GROUP, CS: cs(d) });
// An Indexed colour space as indexed gives, whose base is the name /CS0.
const namesCS0 = (d) => ['Indexed', 'CS0', 255, stream(d, spaces(SIZE))];

test("build issue 139: in a glyph procedure the /CS of a form's /Group that is an array written in the group is parsed again at each Do that draws the form and at each gs that sets it as a soft mask's group form, so it counts once for each, by Do and by gs also where the object order is shuffled, in each parse of a glyph procedure that /CharProcs names more than once, also where the /Group is named by a reference, with the base that the array names under the /ColorSpace in force, in the font's own /Resources and in each of the two dictionaries that a font with no /Resources is read with, and one by a reference, a name, a null or a reference to a null counts no more for a draw more, nor one that only the own content of a page draws", async () => {
  // Each way a form's /Group holds its /CS, with whether pdf.js parses it
  // again at each draw, and what more a draw counts for a base that the
  // array names, which pdf.js looks up under the /ColorSpace in force and
  // parses with it.
  const ways = {
    'an array written in the group': [csOf(indexed), true],
    'an array that names its base under /ColorSpace': [csOf(namesCS0), true, LOOKUP],
    'an array written in a group named by a reference': [(d) => register(d, csOf(indexed)(d)), true],
    'an array by a reference': [csOf((d) => register(d, indexed(d))), false],
    'a name': [csOf(() => 'CS0'), false],
    'a null': [csOf(() => null), false],
    'a reference to a null': [csOf((d) => register(d, null)), false],
  };
  await withKept(NOTHING_KEPT, async () => {
    for (const [way, [group, counts, base = 0]] of Object.entries(ways)) {
      const form = groupedBy(group);
      const each = FORM + (counts ? LOOKUP + base : 0);
      const drawn = (k) => fontWith(
        (d) => ({ a: stream(d, filled('/Fm0 Do '.repeat(k), 24)) }),
        (d) => ({ ColorSpace: { CS0: indexed(d) }, XObject: { Fm0: form(d) } }),
      );
      risesBy(await capsOf([1, 2, 3], drawn), each, `${way}, drawn by Do`);
      risesBy(await capsOf([1, 2, 3], (k) => shuffled(drawn(k))), each, `${way}, drawn by Do, shuffled`);
      const set = (k) => fontWith(
        (d) => ({ a: stream(d, filled('/G0 gs '.repeat(k), 21)) }),
        (d) => ({ ColorSpace: { CS0: indexed(d) }, ...masked(form(d)) }),
      );
      risesBy(await capsOf([1, 2, 3], set), each, `${way}, set by gs`);
      risesBy(await capsOf([1, 2, 3], (k) => shuffled(set(k))), each, `${way}, set by gs, shuffled`);
      // A glyph procedure that /CharProcs names n times is parsed n times
      // and draws the form once in each, so over a form whose /Group holds
      // no /CS the page counts n times what one parse counts: the /CS for
      // the dictionary and, where it is an array written in the group, for
      // the draw. The font here has no /ColorSpace, so a name in the array
      // leads nowhere.
      const named = (drawn) => (n) => fontWith(
        (d) => {
          const proc = stream(d, latin('/Fm0 Do '));
          return Object.fromEntries(['a', 'b', 'c'].slice(0, n).map((name) => [name, proc]));
        },
        (d) => ({ XObject: { Fm0: drawn(d) } }),
      );
      const plain = await capsOf([1, 2, 3], named(groupedBy(() => GROUP)));
      const more = (await capsOf([1, 2, 3], named(form))).map((least, k) => least - plain[k]);
      if (counts) assert.equal(more[0], 2 * LOOKUP, `${way}, one parse of a glyph procedure`);
      risesBy(more, more[0], `${way}, a glyph procedure of n names`);
    }
    const own = (k) => (d, res, page) => {
      contentOf(d, page, filled('/Fm0 Do '.repeat(k), 24));
      setResource(d, res, 'XObject', 'Fm0', groupedBy(csOf(indexed))(d));
    };
    risesBy(await capsOf([1, 2, 3], own), FORM, "an array written in the group, drawn by a page's own content");
    // A font with no /Resources that the page's dictionary and the
    // /Resources of a form the page draws both name is read with the two,
    // and a name is looked up in each. /CS0 stands under the /ColorSpace
    // of one of them, and the array's base counts at each draw whichever
    // it is. What a draw more counts is set against an array over
    // DeviceRGB, so it is the base's count alone.
    for (const holder of ['the page', 'the form']) {
      const lent = (cs, operators, entries) => (k) => (d, res, page) => {
        const font = type3(d, { a: stream(d, filled(operators.repeat(k), 24)) });
        const own = d.context.obj({ Font: { T3: font } });
        setResource(d, res, 'Font', 'T3', font);
        for (const [key, name, value] of entries(groupedBy(csOf(cs))(d))) setResource(d, res, key, name, d.context.obj(value));
        setResource(d, holder === 'the page' ? res : own, 'ColorSpace', 'CS0', d.context.obj(indexed(d)));
        setResource(d, res, 'XObject', 'Fm9', formOf(d, spaces(FORM), own));
        contentOf(d, page, draws('Fm9', 1));
      };
      for (const [how, operators, entries] of [
        ['drawn by Do', '/Fm0 Do ', (form) => [['XObject', 'Fm0', form]]],
        ['set by gs', '/G0 gs ', (form) => [['ExtGState', 'G0', masked(form).ExtGState.G0]]],
      ]) {
        const rises = async (cs) => {
          const caps = await capsOf([1, 2, 3], lent(cs, operators, entries));
          return caps.slice(1).map((least, k) => least - caps[k]);
        };
        const named = await rises(namesCS0);
        const plain = await rises(indexed);
        assert.deepEqual(named.map((rise, k) => rise - plain[k]), [LOOKUP, LOOKUP], `an array that names its base under the /ColorSpace of ${holder}, ${how}`);
      }
    }
  });
});

test('build issue 139: in a glyph procedure a gs whose graphics state has the name /None as its /SMask, and a Do of a name whose /XObject entry is a dictionary and no stream, count nothing more for each operator, and the page is read', async () => {
  await withKept(NOTHING_KEPT, async () => {
    const set = (k) => fontWith(
      (d) => ({ a: stream(d, filled('/G0 gs '.repeat(k), 21)) }),
      () => ({ ExtGState: { G0: { Type: 'ExtGState', SMask: 'None' } } }),
    );
    risesBy(await capsOf([1, 2, 3], set), 0, 'an /SMask of /None');
    const drawn = (k) => fontWith(
      (d) => ({ a: stream(d, filled('/Fm0 Do '.repeat(k), 24)) }),
      () => ({ XObject: { Fm0: { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Group: GROUP } } }),
    );
    risesBy(await capsOf([1, 2, 3], drawn), 0, 'a dictionary under /XObject');
    assert.equal(cap.overCap(await pdfOf(set(3))), 0, 'an /SMask of /None, read');
    assert.equal(cap.overCap(await pdfOf(drawn(3))), 0, 'a dictionary under /XObject, read');
  });
});

test('build issue 139: a glyph procedure that draws, or sets, one name more than the page cap keeps of one is taken to build every form, or every group form of a soft mask, of its dictionary as often as it has Do, or gs, operators, so the /CS array written in each /Group counts that often, and one of as many names as are kept, none of them in the dictionary, counts it no more', async () => {
  const setsOf = (n) => latin(Array.from({ length: n }, (_, k) => `/S${k} gs `).join(''));
  // What a font counts whose one glyph procedure holds the operators
  // given, with a form under /XObject and a soft mask's group form under
  // /ExtGState whose /CS is an array written in the group, less what it
  // counts where the /CS is the same array by a reference, which pdf.js
  // parses once.
  const beside = async (proc) => {
    const least = async (cs) => leastCap(await pdfOf(fontWith(
      (d) => ({ a: stream(d, proc) }),
      (d) => ({ XObject: { Fm1: groupedBy(csOf(cs))(d) }, ...masked(groupedBy(csOf(cs))(d)) }),
    )));
    return withKept(NOTHING_KEPT, async () => (await least(indexed)) - (await least((d) => register(d, indexed(d)))));
  };
  assert.equal(await beside(namesOf(cap.MOST_DRAWN)), 0, 'as many Do names as are kept, none in the dictionary');
  assert.equal(await beside(namesOf(cap.MOST_DRAWN + 1)), (cap.MOST_DRAWN + 1) * LOOKUP, 'one Do name more than are kept');
  assert.equal(await beside(setsOf(cap.MOST_DRAWN)), 0, 'as many gs names as are kept, none in the dictionary');
  assert.equal(await beside(setsOf(cap.MOST_DRAWN + 1)), (cap.MOST_DRAWN + 1) * LOOKUP, 'one gs name more than are kept');
});

test('build issue 139: the /CS array written in the /Group of a form that the glyph procedure of a Type 3 font written in a form draws counts at each draw of each load of the font, the later loads too', async () => {
  // A page that draws Fm0 so many times, whose own dictionary holds a
  // Type 3 font whose glyph procedure draws Fm1 twice, with the /CS given
  // in Fm1's /Group.
  const loaded = (cs) => (k) => (d, res, page) => {
    contentOf(d, page, filled('/Fm0 Do '.repeat(k), 24));
    const font = type3Entries({ a: stream(d, draws('Fm1', 2)) }, { XObject: { Fm1: groupedBy(csOf(cs))(d) } });
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), { Font: { T3: font } }));
  };
  await withKept(NOTHING_KEPT, async () => {
    const written = await capsOf([1, 2, 3], loaded(indexed));
    const referred = await capsOf([1, 2, 3], loaded((d) => register(d, indexed(d))));
    for (const k of [1, 2, 3]) assert.equal(written[k - 1] - referred[k - 1], 2 * k * LOOKUP, `${k} loads`);
  });
});

test('build issue 139: in a glyph procedure the /TR of a soft mask is made again at each gs that sets the mask, so a function there counts once for each gs beside its count for the dictionary, where it is written in the mask and where it is named there by a reference, and a null, a reference to a null or a name counts nothing', async () => {
  // Each way a soft mask holds its /TR, with whether it names a function.
  const ways = {
    'a function written in the mask': [() => EXPONENTIAL, true],
    'a function by a reference': [(d) => register(d, EXPONENTIAL), true],
    'a null': [() => null, false],
    'a reference to a null': [(d) => register(d, null), false],
    'a name': [() => 'Identity', false],
  };
  const set = (transfer) => (k) => fontWith(
    (d) => ({ a: stream(d, filled('/G0 gs '.repeat(k), 21)) }),
    (d) => ({ ExtGState: { G0: { Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: formOf(d, spaces(FORM), {}), ...(transfer ? { TR: transfer(d) } : {}) } } } }),
  );
  await withKept(NOTHING_KEPT, async () => {
    const plain = await capsOf([0, 1, 2, 3], set(null));
    for (const [way, [transfer, counts]] of Object.entries(ways)) {
      const caps = await capsOf([0, 1, 2, 3], set(transfer));
      // What the dictionary counts of the function, with no gs.
      const one = caps[0] - plain[0];
      assert.ok(counts ? one > 0 : one === 0, `${way}: the dictionary counts ${one}`);
      for (const k of [1, 2, 3]) assert.equal(caps[k] - plain[k], (k + 1) * one, `${way}, ${k} gs`);
    }
  });
});

test('build issue 139: the draws that a later load of a Type 3 font written in a form makes count what pdf.js keeps of a draw with the font loaded, once for each load by the factor of a later load, and not to the font or the page whose operators make the load', async () => {
  // The font written in the form has one glyph procedure, which draws a
  // second form twice.
  for (const times of [1, 2, 3]) {
    const page = await pdfOf(written3(draws('Fm0', times)));
    assert.equal(sumAt(page, { draw: EACH, reload: 1 }), times * 2 * EACH, `a page that draws the form ${times} times`);
    assert.equal(sumAt(page, { draw: EACH, reload: 3 }), (1 + (times - 1) * 3) * 2 * EACH, `a page that draws the form ${times} times, at three fonts for each later load`);
    // A glyph procedure of another font draws the form: its own draws of
    // the form count to it, and the two of each load to the font loaded.
    const glyph = await pdfOf(
      fontWith(
        (d) => ({ a: stream(d, draws('Fm0', times)) }),
        (d) => ({ XObject: { Fm0: formOf(d, spaces(FORM), { Font: { W: type3Entries({ a: stream(d, GLYPH) }, { XObject: { Fm1: formOf(d, spaces(FORM)) } }) } }) } }),
      ),
    );
    assert.equal(sumAt(glyph, { draw: EACH, reload: 1 }), (times + times * 2) * EACH, `a glyph procedure that draws the form ${times} times`);
  }
});

test('build issue 139: the sum for the document counts as shipped the floor and the rate of a kept load, the rate of a font file, the factor of a later load of a Type 3 font, and what pdf.js keeps of a draw and of a group on the glyph path', async () => {
  const BYTES = 5;
  const plain = await pdfOf((d, res, page) => {
    contentOf(d, page, draws('Fm0', 3));
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), { Font: { F0: fontEntries(stream(d, spaces(BYTES))) } }));
  });
  assert.equal(leastCap(plain), Math.ceil(2 * (cap.BYTES_A_KEPT_LOAD + BYTES * cap.BYTES_A_KEPT_LOADED_BYTE)), 'two loads beyond the first of a font of five bytes');
  assert.ok(cap.BYTES_A_KEPT_LOAD > 0 && cap.BYTES_A_KEPT_LOADED_BYTE > 0, 'a kept load has a floor and a rate');
  const filed = await pdfOf((d, res, page) => {
    contentOf(d, page, draws('Fm0', 3));
    setResource(d, res, 'XObject', 'Fm0', formOf(d, spaces(FORM), { Font: { F0: { Type: 'Font', Subtype: 'TrueType', BaseFont: 'Test', FontDescriptor: { Type: 'FontDescriptor', FontName: 'Test', FontFile2: stream(d, spaces(BYTES)) } } } }));
  });
  assert.equal(leastCap(filed), Math.ceil(2 * (cap.BYTES_A_KEPT_LOAD + BYTES * cap.BYTES_A_KEPT_LOADED_FILE_BYTE)), 'two loads beyond the first of a font with a font file of five bytes');
  assert.ok(cap.BYTES_A_KEPT_LOADED_FILE_BYTE > cap.BYTES_A_KEPT_LOADED_BYTE, 'a byte of a font file keeps more than a byte of another stream');
  // What the sum counts of the Type 3 font at its first load, far above
  // what the page counts, and then with one load more.
  const first = leastCap(await pdfOf(written3(draws('Fm0', 1))));
  assert.equal(leastCap(await pdfOf(written3(draws('Fm0', 2)))), first + Math.ceil(cap.KEPT_A_RELOAD * first), 'one load beyond the first of a Type 3 font');
  assert.ok(cap.KEPT_A_RELOAD > 1, 'a later load of a Type 3 font counts more than the first');
  for (const [words, group, more] of [
    ['a form', {}, cap.BYTES_A_KEPT_DRAW],
    ['a form with a /Group', { Group: GROUP }, cap.BYTES_A_KEPT_DRAW + cap.BYTES_A_KEPT_GROUP],
  ]) {
    const pdf = await pdfOf(
      fontWith(
        (d) => ({ a: stream(d, draws('Fm0', 2)) }),
        (d) => ({ XObject: { Fm0: stream(d, spaces(FORM), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...group }) } }),
      ),
    );
    assert.equal(leastCap(pdf) - withKept({ draw: 0, group: 0 }, () => leastCap(pdf)), 2 * more, `two draws of ${words} in a glyph procedure`);
  }
  assert.ok(cap.BYTES_A_KEPT_DRAW > 0 && cap.BYTES_A_KEPT_GROUP > 0, 'a draw and a group each keep something');
});

test('build issue 139: a tiling pattern with a /Resources of its own that a glyph procedure paints with and that a form it draws paints with too is parsed once in each, so what its /Resources hold counts twice, once as the walk counted it and once more, also where the object order is shuffled', async () => {
  const paints = latin('/Pattern cs /P0 scn ');
  const glyph = latin('/Pattern cs /P0 scn /Fm0 Do ');
  const both = (d) => {
    const tile = stream(d, spaces(FORM), { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: { ColorSpace: { CS0: indexed(d) } } });
    return { Pattern: { P0: tile }, XObject: { Fm0: formOf(d, paints, { Pattern: { P0: tile } }) } };
  };
  const font = fontWith((d) => ({ a: stream(d, glyph) }), both);
  // The glyph procedure, the form, and the pattern with the lookup of its
  // colour space once for the glyph procedure and once for the form.
  const count = glyph.length + paints.length + 2 * (FORM + LOOKUP);
  await withKept(NOTHING_KEPT, async () => {
    countsExactly(await pdfOf(font), count, 1, 'a pattern under two dictionaries');
    countsExactly(await pdfOf(shuffled(font)), count, 1, 'a pattern under two dictionaries, shuffled');
  });
});

test('build issue 139: a Type 3 font written in the own dictionary of a form that a glyph procedure of another font draws is loaded once for each parse of the form, so the inline image of its glyph procedure counts its decoded size to the page once for each load, and to the sum for the document once for each load and no more', async () => {
  for (const times of [1, 2, 3]) {
    const glyph = draws('Fm0', times);
    const font = fontWith(
      (d) => ({ a: stream(d, glyph) }),
      (d) => ({ XObject: { Fm0: formOf(d, spaces(FORM), { Font: { W: type3Entries({ a: stream(d, INLINE) }) } }) } }),
    );
    const pdf = await pdfOf(font);
    // The glyph procedure that draws the form, and for each load the form
    // and the glyph procedure of the font written there with its image.
    withKept(NOTHING_KEPT, () => countsExactly(pdf, glyph.length + times * (FORM + INLINE.length + SIZED * cap.BYTES_AN_IMAGE_BYTE), 1, `${times} draws, to the page`));
    // A charge for a kept byte of an image far above what the page counts.
    const EACH = 2 ** 12;
    withKept({ ...NOTHING_KEPT, imageByte: EACH }, () => assert.equal(leastCap(pdf), times * SIZED * EACH, `${times} draws, the images kept`));
    // The font that draws the form keeps its own operators, one for each
    // draw. The font written in the form keeps the three of its glyph
    // procedure once for each load.
    withKept({ ...NOTHING_KEPT, operator: EACH }, () => assert.equal(leastCap(pdf), (times + times * 3) * EACH, `${times} draws, the operators kept`));
  }
});

test('build issue 139: a glyph procedure that paints by sh with more names than the page cap keeps is taken to paint every shading of its dictionary as often as it has sh operators, and one with that many names, none of them in the dictionary, paints none again', async () => {
  const names = (n) => latin(Array.from({ length: n }, (_, i) => `/N${i} sh`).join(' '));
  const font = (n) =>
    fontWith(
      (d) => ({ a: stream(d, names(n)) }),
      (d) => ({ Shading: { Sh0: stream(d, spaces(SIZE), gridEntries) } }),
    );
  await withKept(NOTHING_KEPT, async () => {
    countsExactly(await pdfOf(font(cap.MOST_DRAWN)), names(cap.MOST_DRAWN).length + SIZE + GRID, 1, 'as many names as are kept');
    countsExactly(await pdfOf(font(cap.MOST_DRAWN + 1)), names(cap.MOST_DRAWN + 1).length + SIZE + (cap.MOST_DRAWN + 1) * GRID, 1, 'one name more than are kept');
  });
});
