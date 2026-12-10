'use strict';

// Reads a Chromium net log, written by the app run with --log-net-log=<file>, for
// T5.1 (spec section 2.5). The log records requests too short for the poll of
// tools/net-watch.ps1 to see. T5.1 passes on the log when it holds:
//
//   - no host resolution: no event whose type starts with HOST_RESOLVER
//   - no connect to a remote host: no TCP_CONNECT, TCP_CONNECT_ATTEMPT,
//     UDP_CONNECT or SOCKET_CONNECT event naming an address other than loopback
//     or unspecified. UDP is checked as well as TCP
//   - no PAC script fetch, since the proxy service makes it and the session's
//     filter does not see it
//   - no URL request at all. A request the session's filter cancels never
//     reaches the network service, so it is not in the log, and the data panel
//     shows the block log's count apart (ruled on build issue 22, F-B)
//
// The log is plain JSON with a constants part that names each number. A log cut
// off by a process that was stopped ends inside its list of events, and is read
// up to its last whole event.

const { isLocal } = require('./addresses');

// The log's JSON, or, when it was cut off, its constants and its events up to the
// last whole one. Chromium writes the constants first, then one event a line.
function parseNetLog(text) {
  try {
    return { log: JSON.parse(text), truncated: false };
  } catch (error) {
    const at = text.search(/"events"\s*:\s*\[/);
    let constants;
    try {
      constants = at < 0 ? null : JSON.parse(`${text.slice(0, at).replace(/,\s*$/, '')}}`).constants;
    } catch {
      constants = null;
    }
    if (!constants) throw new Error(`the net log is not JSON: ${error.message}`);
    const events = [];
    for (const line of text.slice(text.indexOf('[', at) + 1).split('\n')) {
      const s = line.trim().replace(/,$/, '');
      if (!s) continue;
      try {
        events.push(JSON.parse(s));
      } catch {
        break;
      }
    }
    return { log: { constants, events }, truncated: true };
  }
}

// "1.2.3.4:443", "[::1]:443" or "host:80" without its port.
function hostOf(address) {
  const m = /^\[(.*)\](?::\d+)?$/.exec(address) || /^([^:]*)(?::\d+)?$/.exec(address);
  return m ? m[1] : address;
}

const CONNECTS = new Set(['TCP_CONNECT', 'TCP_CONNECT_ATTEMPT', 'UDP_CONNECT', 'SOCKET_CONNECT']);

// log: the parsed net log. Returns what the log holds and each problem, so pass
// is problems.length === 0.
function checkNetLog(log) {
  const c = log && log.constants;
  if (!c || !c.logEventTypes || !c.logSourceType || !Array.isArray(log.events)) throw new Error('the net log has no constants or no list of events');
  const typeName = Object.fromEntries(Object.entries(c.logEventTypes).map(([k, v]) => [v, k]));
  const sourceName = Object.fromEntries(Object.entries(c.logSourceType).map(([k, v]) => [v, k]));

  const hostResolutions = [];
  const remoteConnects = [];
  const pacFetches = [];
  const requests = new Map();
  for (const e of log.events) {
    const type = typeName[e.type] || String(e.type);
    const params = e.params || {};
    if (type.startsWith('HOST_RESOLVER')) hostResolutions.push({ source: e.source.id, type, host: params.host ?? null });
    if (CONNECTS.has(type)) {
      for (const address of [params.address, ...(Array.isArray(params.address_list) ? params.address_list : [])]) {
        if (typeof address === 'string' && !isLocal(hostOf(address))) remoteConnects.push({ source: e.source.id, type, address });
      }
    }
    if (type === 'PAC_FILE_DECIDER_FETCH_PAC_SCRIPT' && e.phase === (c.logEventPhase ? c.logEventPhase.PHASE_BEGIN : 1)) pacFetches.push({ source: e.source.id, from: params.source ?? null });
    if (sourceName[e.source.type] === 'URL_REQUEST') {
      const r = requests.get(e.source.id) || { url: null };
      if (r.url === null && typeof params.url === 'string') r.url = params.url;
      requests.set(e.source.id, r);
    }
  }
  const urlRequests = [...requests.values()];
  const hosts = [...new Set(hostResolutions.map((h) => h.host).filter(Boolean))];

  const problems = [];
  if (hostResolutions.length) problems.push(`The net log holds ${hostResolutions.length} host resolution events${hosts.length ? `, for ${hosts.join(', ')}` : ''}.`);
  for (const r of remoteConnects) problems.push(`The net log holds a ${r.type} to ${r.address}, which is not loopback.`);
  if (pacFetches.length) problems.push(`The net log holds ${pacFetches.length} PAC script fetches (${[...new Set(pacFetches.map((p) => p.from))].join(', ')}), which the session's filter does not see.`);
  for (const r of urlRequests) problems.push(`The net log holds a URL request for ${r.url || 'an unnamed URL'}.`);
  return { events: log.events.length, hostResolutions, hosts, remoteConnects, pacFetches, urlRequests, problems };
}

module.exports = { parseNetLog, checkNetLog, hostOf };
