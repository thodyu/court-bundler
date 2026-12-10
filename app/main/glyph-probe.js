'use strict';

// The glyph probe of spec section 2.1, run in the render window before it prints:
// for each distinct character, draw it on a canvas in the index font stack and
// compare the pixels with the same draw of an unassigned code point (U+0378). An
// identical draw is the missing-glyph box. Returns the missing characters as
// U+XXXX. Taken from the spike, whose SP8 showed it names a character no
// installed font covers.
//
// glyphProbe is turned into source and run in the page, so it uses nothing from
// this module's scope.
function glyphProbe(text, stack) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const draw = (ch) => {
    ctx.clearRect(0, 0, size, size);
    ctx.font = `40px ${stack}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000';
    ctx.fillText(ch, 8, 8);
    return Array.prototype.join.call(ctx.getImageData(0, 0, size, size).data, ',');
  };
  const box = draw('͸');
  return [...new Set(Array.from(text))]
    .filter((ch) => ch.trim() !== '' && draw(ch) === box)
    .map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
}

// Source that probes the given text.
function probeSource(text, stack) {
  return `(${glyphProbe.toString()})(${JSON.stringify(text)}, ${JSON.stringify(stack)})`;
}

// Source that probes every character the page shows.
function pageProbeSource(stack) {
  return `(${glyphProbe.toString()})(document.body.innerText, ${JSON.stringify(stack)})`;
}

module.exports = { glyphProbe, probeSource, pageProbeSource };
