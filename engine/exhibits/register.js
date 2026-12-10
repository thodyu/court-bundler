'use strict';

// The marks register (spec F2, section 4.6), through the event store. Each
// exhibit is named `<affidavit>/<n>`, its place in the affidavit, so a rebuild of
// the same affidavit keeps its marks. A new mark is taken from nextMark and
// recorded with recordMatterEvent, never writeEvent, so a clash refuses a plain
// assign. The marks the set prints come from a fresh readMatter after the last
// mark is recorded, and a final build refuses while finalBuildBlock is blocked.

const store = require('../store');
const { own } = require('../store/keyed');
const { Refusal } = require('./refusal');

const exhibitId = (affidavit, n) => `${affidavit}/${n}`;

function refuseIfBlocked(state, deponent) {
  const block = store.finalBuildBlock(state, deponent);
  if (block.blocked) throw new Refusal('mark-clash', block.message, { ruleId: 'ST-EXH-RUN', clashes: block.clashes, unread: block.unread });
}

const heldBy = (state, deponent) => {
  const entry = own(state.register, store.deponentKey(deponent));
  return (exhibit) => (entry ? own(entry.exhibits, exhibit) : undefined);
};

// Resolves with { marks, state }: the mark of each exhibit, in order, and the
// fresh state they were read from. identity: { pc, user, now } for the events
// written.
async function markExhibits({ matter, cacheDir, affidavit, deponent, initials, count, identity }) {
  const ids = Array.from({ length: count }, (_, i) => exhibitId(affidavit, i + 1));
  const { state } = await store.openMatter(matter, { cacheDir });
  refuseIfBlocked(state, deponent);

  const held = heldBy(state, deponent);
  for (const id of ids) {
    const h = held(id);
    const given = h && store.parseMark(h.mark).initials;
    if (h && given !== initials) {
      throw new Refusal('initials', `Exhibit ${id.slice(affidavit.length + 1)} of this affidavit already holds ${h.mark}, given with the initials ${given}, not ${initials}. A mark once given stays. Build with ${given}, or name a new affidavit.`);
    }
  }

  // Marks rise from the next free one, one per unmarked exhibit, in order.
  let next = store.parseMark(store.nextMark(state, deponent, initials)).number;
  for (const id of ids) {
    if (held(id)) continue;
    try {
      await store.recordMatterEvent(matter, { type: 'mark.assign', deponent, exhibit: id, mark: store.markOf(initials, next) }, { ...identity, cacheDir });
    } catch (error) {
      // Another PC gave a mark in the meantime, and the store refused this one.
      // Its message is shown as it is.
      const block = store.finalBuildBlock(await store.readMatter(matter), deponent);
      if (block.blocked) throw new Refusal('mark-clash', error.message, { ruleId: 'ST-EXH-RUN', clashes: block.clashes, unread: block.unread });
      throw error;
    }
    next += 1;
  }

  const fresh = await store.readMatter(matter);
  refuseIfBlocked(fresh, deponent);
  const now = heldBy(fresh, deponent);
  return { marks: ids.map((id) => ({ exhibit: id, mark: now(id).mark })), state: fresh };
}

// Records which exhibit keeps a mark held twice, and the new mark of each other
// (a mark.resolve event). A clash whose exhibits were all moved off the mark by
// plain assigns still needs one. moves: [{ exhibit, mark }]. Resolves with the
// event's file name. The store refuses an incomplete resolution with its message.
function resolveMark(matter, { deponent, mark, keep, moves }, identity = {}) {
  return store.recordMatterEvent(matter, { type: 'mark.resolve', deponent, mark, keep, moves }, identity);
}

module.exports = { markExhibits, resolveMark, exhibitId };
