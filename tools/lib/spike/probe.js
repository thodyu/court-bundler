'use strict';

// The glyph probe of spec section 2.1, for the spike's SP8. The probe itself is the
// app's (app/main/glyph-probe.js), so SP8 proves the probe the app runs.

const { probeSource } = require('../../../app/main/glyph-probe');

// A character as U+XXXX, as the probe names it.
const codePoint = (ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

module.exports = { probeSource, codePoint };
