'use strict';

// Invented content for the fixtures (spec section 5.1). Party names are plainly
// fictional, the deponent is "Test Alpha Kappa" and the firm is "Example Firm
// (synthetic)". Nothing here comes from a real matter, firm or person. Every
// string is plain ASCII, so pdf-lib's standard fonts can draw it.

const { encodePng } = require('./png');

const MARKER = 'SYNTHETIC TEST DOCUMENT';
const CLAIMANT = 'Alpha Synthetic Pte Ltd';
const DEFENDANT = 'Beta Synthetic Pte Ltd';
const DEPONENT = 'Test Alpha Kappa';
const FIRM = 'Example Firm (synthetic)';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "2 November 2026" from "2026-11-02". A missing or impossible date throws, so a
// manifest gap can never print as text.
function longDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso)) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) {
    throw new Error(`${iso} is not a date`);
  }
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const SUBJECTS = [
  'The supplier',
  'The purchaser',
  'The site team',
  'The contractor',
  'The project manager',
  'The accounts team',
  'The quantity surveyor',
  'The warehouse',
];
const VERBS = ['confirmed', 'queried', 'noted', 'disputed', 'accepted', 'recorded', 'requested', 'reviewed'];
const OBJECTS = [
  'the delivery of the synthetic panels',
  'the revised schedule of works',
  'the invoice for the second instalment',
  'the defects listed at the joint inspection',
  'the request to extend the completion date',
  'the minutes of the last site meeting',
  'the quantity of steel delivered to the yard',
  'the variation order for the loading bay',
  'the terms of the purchase order',
  'the warranty for the cooling units',
];
const TAILS = [
  'in writing',
  'at the weekly meeting',
  'by telephone',
  'without further comment',
  'for the record',
  'after a site visit',
  'subject to contract',
  'on the same day',
];

function sentence(rng) {
  return `${rng.pick(SUBJECTS)} ${rng.pick(VERBS)} ${rng.pick(OBJECTS)} ${rng.pick(TAILS)}.`;
}

function paragraph(rng, min = 2, max = 5) {
  const n = rng.between(min, max);
  return Array.from({ length: n }, () => sentence(rng)).join(' ');
}

const ITEMS = [
  'Synthetic wall panel, grade A',
  'Galvanised fixing bracket',
  'Labour, installation crew',
  'Cooling unit, model S',
  'Transport to site',
  'Scaffold hire, per week',
  'Sealant, per carton',
];

// Invoice lines with amounts in cents, so the sums are exact.
function invoiceLines(rng) {
  const n = rng.between(3, 6);
  return Array.from({ length: n }, () => {
    const qty = rng.between(1, 40);
    const unit = rng.between(500, 90000);
    return { item: rng.pick(ITEMS), qty, unit, total: qty * unit };
  });
}

const money = (cents) => `S$${(cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

// A synthetic photo: smooth seeded colour fields with a horizon, no real scene.
function photoPng(rng, width = 480, height = 320) {
  const waves = Array.from({ length: 3 }, () => ({
    fx: (rng.float() * 6 + 1) / width,
    fy: (rng.float() * 6 + 1) / height,
    phase: rng.float() * Math.PI * 2,
  }));
  const horizon = height * (0.35 + rng.float() * 0.3);
  const sky = [rng.between(90, 160), rng.between(140, 200), rng.between(200, 250)];
  const ground = [rng.between(80, 140), rng.between(90, 150), rng.between(40, 90)];
  return encodePng(width, height, (x, y) => {
    const base = y < horizon ? sky : ground;
    const shade = waves.reduce((s, w, i) => s + Math.sin(x * w.fx * 6.28 + y * w.fy * 6.28 + w.phase) * (12 - i * 3), 0);
    return base.map((c) => Math.max(0, Math.min(255, Math.round(c + shade))));
  });
}

module.exports = {
  MARKER,
  CLAIMANT,
  DEFENDANT,
  DEPONENT,
  FIRM,
  longDate,
  sentence,
  paragraph,
  invoiceLines,
  money,
  photoPng,
};
