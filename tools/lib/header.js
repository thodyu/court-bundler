'use strict';

// The README header for GitHub's dark theme (build issue 206, ruling 10). The README header,
// docs/logo/readme-header.png, is the final lockup that Chromium drew at 4 times on a clear ground, with its
// wordmark in ink, which GitHub's dark ground all but hides. The dark header is the same pixels with each pixel of
// the wordmark that is not clear made white at its own alpha. The mark keeps the logo's ink and white, which read on
// a dark ground. The wordmark starts at unit 35 of the lockup, which is pixel 140 of the header, and the mark ends
// before it (test/docs/logo-files.test.js).

const HEADER = 'docs/logo/readme-header.png';
const HEADER_DARK = 'docs/logo/readme-header-dark.png';
const WORDMARK_FROM = 140;

// The dark header's pixels, from the header's { width, height, rgba }.
function darkHeader({ width, height, rgba }) {
  const out = Buffer.from(rgba);
  for (let y = 0; y < height; y += 1) {
    for (let x = WORDMARK_FROM; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (out[i + 3] !== 0) out.fill(255, i, i + 3);
    }
  }
  return { width, height, rgba: out };
}

module.exports = { HEADER, HEADER_DARK, darkHeader };
