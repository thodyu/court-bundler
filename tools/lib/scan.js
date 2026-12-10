'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HOOKS = ['preinstall', 'install', 'postinstall'];

// Walks a node_modules folder, scoped and nested folders included, and returns
// {hits, errors}. A hit is a package whose package.json holds an install hook.
// An error is a package.json that cannot be read or parsed, or a symbolic link. Paths are relative
// to the scanned folder, with forward slashes.
function scanInstallScripts(nodeModules) {
  const hits = [];
  const errors = [];

  function visitPackage(dir, rel) {
    const manifest = path.join(dir, 'package.json');
    if (fs.existsSync(manifest)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      } catch {
        errors.push({ path: `${rel}/package.json`, message: 'cannot be parsed' });
      }
      const scripts = parsed && typeof parsed === 'object' ? parsed.scripts : undefined;
      if (scripts && typeof scripts === 'object') {
        const found = HOOKS.filter((hook) => Object.hasOwn(scripts, hook));
        if (found.length > 0) hits.push({ path: rel, hooks: found });
      }
    }
    const nested = path.join(dir, 'node_modules');
    if (fs.existsSync(nested)) visitFolder(nested, `${rel}/node_modules`);
  }

  function visitFolder(folder, rel) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name === '.bin') continue;
      const dir = path.join(folder, entry.name);
      const entryRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
      // A registry install holds no links. One here came from a workspace or a file: dependency,
      // and its scripts would run unseen, so it is reported and never followed.
      if (entry.isSymbolicLink()) {
        errors.push({ path: entryRel, message: 'symbolic link, not followed' });
        continue;
      }
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('@')) visitFolder(dir, entryRel);
      else visitPackage(dir, entryRel);
    }
  }

  visitFolder(nodeModules, '');
  return { hits, errors };
}

function formatReport({ hits, errors }) {
  const lines = [
    ...hits.map((h) => `${h.path}: ${h.hooks.join(', ')}`),
    ...errors.map((e) => `${e.path}: ${e.message}`),
  ];
  return lines.sort();
}

module.exports = { HOOKS, scanInstallScripts, formatReport };
