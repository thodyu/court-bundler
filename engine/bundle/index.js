'use strict';

// The bundle of documents builder (spec F1). Pure Node, with no Electron import:
// the index is rendered by a renderer passed in (app/main/index-renderer.js in the
// app).
//
//   documents.js    a file read and refused when added, and the inputs' checks
//   order.js        chronological order, the user's reorder, each form's sections
//   index-model.js  what the cover and the index on Form 21 or 22 print
//   html.js         the cover and the index as HTML, and their stylesheet
//   plan.js         the build plan: the two renders, the start pages, the stamps,
//                   the bookmarks, then the file and its build record
//   build.js        buildBundle, in that order, with the checks and the output
//
// Shared with the exhibit set and the fixtures:
//
//   frame.js        the page as the reader sees it
//   stamp.js        the page number at the top right
//   outline.js      bookmarks as hand-built outline objects
//   output.js       the merge, canonical JSON, the Info dictionary and trailer ID

const { buildBundle, NAMES } = require('./build');
const { addDocument } = require('./documents');
const { proposedOrder, indexOrder } = require('./order');
const { STYLESHEET, FONT_STACK, CSP } = require('./html');
const { PROFILE } = require('./plan');
const { Refusal } = require('../exhibits/refusal');

module.exports = { buildBundle, addDocument, proposedOrder, indexOrder, STYLESHEET, FONT_STACK, CSP, PROFILE, NAMES, Refusal };
