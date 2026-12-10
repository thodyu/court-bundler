'use strict';

// Every fixture of spec section 5.2, with what making it needs. poppler: it has
// image-only scanned pages, made with Poppler's pdftoppm. large: it is over 50 MB.
// CI has no Poppler and must stay fast, so the tests leave both kinds to a run by
// hand.

const { documentSet, setNeedsPoppler } = require('./fixtures/sets');
const { brokenState } = require('./fixtures/broken-state');
const raw = require('./fixtures/raw');
const { readManifest } = require('./manifest');

const BUILDERS = {
  'broken-state': brokenState,
  'limits-pages': raw.limitsPages,
  'limits-size': raw.limitsSize,
  encrypted: raw.encrypted,
  damaged: raw.damaged,
};

const NAMES = [
  'state-agreed',
  'state-disputed',
  'state-agreed-auth',
  'broken-state',
  'limits-docs',
  'limits-pages',
  'limits-size',
  'rotation',
  'encrypted',
  'damaged',
  'unicode',
  'dpi-400',
  'aff-state-11',
  'aff-state-10',
  'aff-state-order',
  'aff-body-numbered',
  'perf-450',
  'perf-600',
];

// The spec names two fixtures by their file names.
const ALIASES = { 'encrypted.pdf': 'encrypted', 'damaged.pdf': 'damaged' };

const FIXTURES = NAMES.map((name) => {
  const manifest = readManifest(name);
  const build = BUILDERS[name] || documentSet;
  return {
    name,
    manifest,
    build,
    poppler: build === documentSet && setNeedsPoppler(manifest),
    large: name === 'limits-size',
  };
});

function find(name) {
  const fixture = FIXTURES.find((f) => f.name === (ALIASES[name] || name));
  if (!fixture) throw new Error(`no fixture named ${name}. Names: ${NAMES.join(', ')}`);
  return fixture;
}

module.exports = { FIXTURES, find };
