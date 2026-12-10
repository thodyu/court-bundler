'use strict';

// The session's settings of spec section 4.2, taken from the spike with build issue 6's
// fixes: the spellchecker off, every permission denied, every download refused,
// and every request whose scheme is not app:, devtools: or blob: cancelled and
// written to the block log the data panel reads. The spike's filter also let
// file: and data: through for its own pages. The app serves its pages from app://
// (protocol.js), so it does not.
//
// The PDF window (pdf-window.js, ruled on build issue 22, D1) shows a build in Electron's
// built-in PDF viewer, which runs from its own origin and loads Chromium's
// built-in WebUI files from chrome://resources/, served from Electron's own pack
// files, not the network. Without them the window is blank. So for that window
// only, found by the request's webContentsId, the filter also lets through that
// one extension origin and that one chrome: host. The viewer's download button
// would write a copy outside the matter folder, so every download is refused and
// written to the block log.

const ALLOWED = new Set(['app:', 'devtools:', 'blob:']);
const VIEWER_ID = 'mhjfbmdgcfjbbpaeojofohoefgiehjai';

// Whether the session lets a request through. viewer: the request comes from
// the PDF window.
function isAllowedUrl(url, { viewer = false } = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (ALLOWED.has(parsed.protocol)) return true;
  if (!viewer) return false;
  return (parsed.protocol === 'chrome-extension:' && parsed.host === VIEWER_ID) || (parsed.protocol === 'chrome:' && parsed.host === 'resources');
}

// The requests cancelled and the downloads refused, as { url, time } and
// { url, kind: 'download', time }, for the data panel.
const blockLog = [];

// viewerContents(id): whether the web contents of that ID is the PDF window's.
function lockDown(session, { viewerContents = () => false } = {}) {
  session.setSpellCheckerEnabled(false);
  session.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  session.setPermissionCheckHandler(() => false);
  session.webRequest.onBeforeRequest((details, done) => {
    if (isAllowedUrl(details.url, { viewer: viewerContents(details.webContentsId) })) return done({});
    blockLog.push({ url: details.url, time: new Date().toISOString() });
    return done({ cancel: true });
  });
  session.on('will-download', (event, item) => {
    event.preventDefault();
    blockLog.push({ url: item.getURL(), kind: 'download', time: new Date().toISOString() });
  });
}

module.exports = { isAllowedUrl, lockDown, blockLog, VIEWER_ID };
