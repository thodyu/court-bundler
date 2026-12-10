'use strict';

// The addresses T5.1 allows (spec section 2.5): loopback (127.0.0.0/8, ::1, and
// 127.0.0.0/8 written as an IPv4-mapped IPv6 address) and unspecified (0.0.0.0,
// ::). Every other address, and a host name, is remote. A zone such as %1 is
// dropped first.

const IPV4_LOOPBACK = /^127(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

// An IPv6 address as its eight groups, each a number, or null.
function groups6(a) {
  if (!/^[0-9a-f:]+$/.test(a) || (a.match(/::/g) || []).length > 1) return null;
  const [left, right] = a.includes('::') ? a.split('::') : [a, null];
  const l = left ? left.split(':') : [];
  const r = right ? right.split(':') : [];
  const fill = right === null ? 0 : 8 - l.length - r.length;
  if (fill < 0 || (right === null && l.length !== 8)) return null;
  const all = [...l, ...Array(fill).fill('0'), ...r];
  if (all.length !== 8 || all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

function isLocal(address) {
  if (typeof address !== 'string') return false;
  const a = address.trim().toLowerCase().replace(/%.*$/, '');
  if (a === '0.0.0.0' || IPV4_LOOPBACK.test(a)) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return IPV4_LOOPBACK.test(mapped[1]);
  const g = groups6(a);
  return Boolean(g) && g.slice(0, 7).every((x) => x === 0) && (g[7] === 0 || g[7] === 1);
}

module.exports = { isLocal };
