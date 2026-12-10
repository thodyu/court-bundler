'use strict';

// Numbers as the check lines write them: whole numbers with thousands commas
// ("10,000"), a count with its noun ("1 document", "101 documents"), and a byte
// count in megabytes to two places ("420.50").

const WHOLE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const TWO_PLACES = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// count(10000) is "10,000". count(1, 'page') is "1 page", count(2, 'page') "2 pages".
const count = (n, noun) => (noun ? `${WHOLE.format(n)} ${n === 1 ? noun : `${noun}s`}` : WHOLE.format(n));

const megabytes = (bytes, perMegabyte) => TWO_PLACES.format(bytes / perMegabyte);

module.exports = { count, megabytes };
