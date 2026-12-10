'use strict';

// The contrast of a text against its background, as WCAG 2.2 measures it
// (success criterion 1.4.3, level AA), for build issue 201's ruling 7. tokens.test.js
// judges each pair of colour tokens with it, and screens-electron.test.js judges
// what the Electron screen run read from the rendered page: the computed colour
// of each text and the computed background of each element behind it.
//
// A colour is { r, g, b, a }, r, g and b from 0 to 255 and a from 0 to 1.

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
// Chromium's computed forms: rgb(1, 2, 3), rgba(1, 2, 3, 0.5) and rgb(1 2 3 / 0.5).
const RGB = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i;

// The colour a token or a computed style names. Any other form throws, so a
// colour the judge cannot read is never passed over.
function parse(colour) {
  const text = String(colour).trim();
  const hex = HEX.exec(text);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
    return { r, g, b, a: 1 };
  }
  const rgb = RGB.exec(text);
  if (rgb) {
    const [r, g, b] = rgb.slice(1, 4).map(Number);
    const a = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number(rgb[4].slice(0, -1)) / 100 : Number(rgb[4]);
    if ([r, g, b].every((c) => c >= 0 && c <= 255) && a >= 0 && a <= 1) return { r, g, b, a };
  }
  throw new Error(`${JSON.stringify(colour)} is not a colour this check reads (#rgb, #rrggbb, rgb() or rgba())`);
}

// The colour seen where `top` lies over the opaque colour `under`.
function over(top, under) {
  const mix = (c) => top[c] * top.a + under[c] * (1 - top.a);
  return { r: mix('r'), g: mix('g'), b: mix('b'), a: 1 };
}

// WCAG's relative luminance of an opaque colour.
function luminance({ r, g, b }) {
  const linear = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

// WCAG's contrast ratio of a text colour on an opaque background, from 1 to 21.
// A text colour that is not opaque is first laid over the background.
function ratio(text, background) {
  const [a, b] = [luminance(over(text, background)), luminance(background)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const WHITE = { r: 255, g: 255, b: 255, a: 1 };

// The opaque colour behind a text: the page's white canvas, with each
// background laid over it in turn, the outermost element's first. backgrounds:
// the computed background colours from the text's own element outwards.
function behind(backgrounds) {
  return [...backgrounds].reverse().reduce((under, colour) => over(parse(colour), under), WHITE);
}

// The ratio AA needs: 3 for large text, which is 24 px or more, or 18.66 px
// (14 pt) or more when bold, and 4.5 for any other text.
const LARGE = { px: 24, boldPx: 18.66, bold: 700 };
const needed = (sizePx, weight) => (sizePx >= LARGE.px || (sizePx >= LARGE.boldPx && weight >= LARGE.bold) ? 3 : 4.5);

// One text as the page showed it: { text, color, backgrounds, size, weight },
// the sizes in px. Gives its ratio, the ratio it needs and whether it passes.
function judge(reading) {
  const got = ratio(parse(reading.color), behind(reading.backgrounds));
  const need = needed(Number(reading.size), Number(reading.weight));
  if (!Number.isFinite(got) || !(Number(reading.size) > 0)) throw new Error(`the reading ${JSON.stringify(reading)} gives no ratio`);
  return { ratio: got, needed: need, ok: got >= need };
}

// Whether a computed value, such as "boxShadow: rgb(1, 2, 3) 0px 0px 2px", names
// a colour: one of its colour functions is that colour and is not clear. A
// colour function this file does not read throws, as parse does.
const FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\([^()]*\)/gi;
function names(value, colour) {
  return [...String(value).matchAll(FUNCTION)].some((m) => {
    const c = parse(m[0]);
    return c.a > 0 && c.r === colour.r && c.g === colour.g && c.b === colour.b;
  });
}

module.exports = { parse, over, luminance, ratio, behind, needed, judge, names };
