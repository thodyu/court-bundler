'use strict';

// An exhibit set or a bundle the builders refuse, with a code a screen can act on,
// the rule ID where a rule is the reason, and what the screen shows beside the
// message (the pages, the character, the clashes, the file). The bundle builder
// (engine/bundle/) refuses with the same class and the codes marked "bundle".
//
//   input          an input the set or the bundle cannot be built from
//   matter         the matter folder does not exist
//   initials       initials that cannot make a mark, or an exhibit already
//                  marked with other initials
//   character      a character the sheets' font cannot draw, or (bundle) one the
//                  glyph probe finds no installed font for
//   unreadable     a file that is password-protected or cannot be read as a PDF,
//                  or (bundle) as the JPG or PNG it says it is, or is an
//                  animated PNG, or a PDF with a stream, or a page's content,
//                  whose decoded length cannot be worked out, named with its
//                  object or its page, among them one with a chain of more
//                  filters than decode-cap.js reads (MOST_LAYERS), and a stream
//                  with more readings of its references than the scan takes
//                  (MOST_READINGS), none of the first MOST_READINGS past the cap
//   too-large      a PDF with a stream that decodes past the cap, named with
//                  its object, or (bundle, check report) a page whose content
//                  does, named with its page, or (bundle) a JPG or PNG source
//                  whose decode passes the cap, named with its file, or a PDF
//                  whose streams decode past limits.decodedMost of
//                  decode-cap.js between them, or whose counts, with the
//                  floors charged for its streams and for their readings,
//                  key sets, layers and decode calls (build issue 136), and in the page
//                  cap with its walk of each page's resources and
//                  annotations, take more than its limits.stepsMost steps,
//                  named with its file
//   body-numbered  a body PDF with page numbers it cannot keep (ST-EXH-PAGE)
//   mark-clash     a mark held twice, or an event file not read (ST-EXH-RUN)
//   name           an output name a file name cannot take
//   render         (bundle) a cover over one page, or an index whose second render
//                  takes a different number of pages from its first

class Refusal extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'Refusal';
    this.code = code;
    this.ruleId = extra.ruleId || null;
    Object.assign(this, extra);
  }
}

module.exports = { Refusal };
