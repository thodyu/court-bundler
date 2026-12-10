'use strict';

// The capture of the app's own window with its title bar in the screens' run on Windows (build issue 206, rulings 7
// and 11 (a)). captureWindow needs no Electron, so CI tests what it asks of the desktop (screens-capture.test.js).
//
// The run captures nothing of another window. captureWindow asks the desktop for its list of windows with a picture
// of none (a thumbnail of 0 by 0, which Electron does not capture) and with each window's icon, finds the app's own
// window by its media source id, and gives that one source to grab, which takes its picture. The picture goes to
// file as a PNG, and the icon Windows lists for the window beside it, with -icon before the .png. An empty picture is
// refused, with no file written.
//
// The run captures the window with Electron's theme set dark and then light (build issue 234, ruling 5).
// captureEachTheme sets nativeTheme.themeSource to each theme in turn, waits for Electron to say that its colours
// changed (themeHeard) and then DRAWN_MS more, and has capture take the window's picture to a file named for the theme
// (themeFile). The app gives its windows the icon file of the theme when Electron says so (app/main/icon.js), so each
// capture reads the icon Windows lists for the window on that theme. Each result says what Electron said and whether
// its colours were dark when the capture was taken, and the theme the app was started with is put back at the end,
// also when a capture fails.
//
// A capture not made says why in `why`, and which kind in `reason`: NOT_LISTED when the desktop's list does not hold
// the app's window, as when the run starts from a session that is not an interactive desktop, and EMPTY_PICTURE when
// the window was listed and its picture is empty. The run records the first as "not captured" and fails on the
// second (notCapturedLine), so it tells them apart by `reason` and never by the words of `why`.
//
// desktopCapturer: Electron's, or one made in a test. win: the app's window. grab(source): the picture of that one
// source, as { png, width, height }, which the run takes with grabWindow. file: where the picture goes.
// nativeTheme: Electron's, or one made in a test. wait(ms): resolves after that long, the run's sleep.
// capture(file): captureWindow to that file.

const fs = require('node:fs');

const NO_PICTURE = Object.freeze({ width: 0, height: 0 });
const NOT_LISTED = 'not-listed';
const EMPTY_PICTURE = 'empty-picture';

async function captureWindow({ desktopCapturer, win, grab, file }) {
  const id = win.getMediaSourceId();
  const window = win.getSize();
  const content = win.getContentSize();
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { ...NO_PICTURE }, fetchWindowIcons: true });
  const source = sources.find((s) => s.id === id);
  if (!source) return { made: false, reason: NOT_LISTED, why: `the desktop's list of ${sources.length} windows does not hold it` };
  const picture = await grab(source);
  if (!picture.width || !picture.height || !picture.png.length) return { made: false, reason: EMPTY_PICTURE, why: 'its picture is empty' };
  fs.writeFileSync(file, picture.png);
  const icon = source.appIcon && !source.appIcon.isEmpty() ? source.appIcon : null;
  const iconFile = icon ? file.replace(/\.png$/, '-icon.png') : null;
  if (icon) fs.writeFileSync(iconFile, icon.toPNG());
  return { made: true, file, name: source.name, size: { width: picture.width, height: picture.height }, window, content, iconFile };
}

// The themes the run captures the window on, in the order it sets them.
const THEMES = ['dark', 'light'];

// The file of a theme's capture: file with the theme before its .png, so each theme has a file of its own.
const themeFile = (file, theme) => `${file.replace(/\.png$/, '')}-${theme}.png`;

// How long the run waits for Electron to say that its colours changed, and how long it then leaves the window to be
// drawn again before the capture. The second is a wait and no check: the run's case holds the colours and the icon.
const HEARD_MS = 5000;
const DRAWN_MS = 1500;

// What Electron said after the run set a theme: that its colours changed, nothing since they were the theme's
// already, or nothing within HEARD_MS.
const UPDATED = 'updated';
const NOT_DUE = 'not due';
const NOT_HEARD = 'not heard';

// Sets Electron's theme to dark or light and resolves with what Electron said. When the colours it reports are not
// the theme's, they are due to change, and the run waits for nativeTheme to say updated. The listener is added before
// the theme is set, so a word said at once is heard. It is added after the app's windows added theirs
// (app/main/icon.js's followTheme, when each was made), and listeners hear in the order they were added, so a window
// has been given its icon file by then. The wait ends after HEARD_MS without the word, and the run's case then holds
// the colours Electron reports to the theme.
async function themeHeard({ nativeTheme, wait }, theme) {
  const due = nativeTheme.shouldUseDarkColors !== (theme === 'dark');
  let hear;
  const said = new Promise((resolve) => { hear = () => resolve(UPDATED); });
  nativeTheme.once('updated', hear);
  nativeTheme.themeSource = theme;
  const word = due ? await Promise.race([said, wait(HEARD_MS).then(() => NOT_HEARD)]) : NOT_DUE;
  nativeTheme.removeListener('updated', hear);
  return word;
}

async function captureEachTheme({ nativeTheme, capture, file, wait }) {
  const was = nativeTheme.themeSource;
  const out = {};
  try {
    for (const theme of THEMES) {
      const word = await themeHeard({ nativeTheme, wait }, theme);
      await wait(DRAWN_MS);
      out[theme] = { word, darkColours: nativeTheme.shouldUseDarkColors, ...(await capture(themeFile(file, theme))) };
    }
  } finally {
    nativeTheme.themeSource = was;
    await wait(DRAWN_MS);
  }
  return out;
}

// The report line for a capture the run could not make because the desktop's list does not hold the app's window, and
// null for every other result, which the run holds to its checks: a capture made, and a capture not made for any other
// reason, such as an empty picture.
function notCapturedLine(c) {
  if (c.made !== false || c.reason !== NOT_LISTED) return null;
  return `no capture of the window was made, so its title bar and its icon as Windows lists it were not read: ${c.why}. The title bar and taskbar shot is taken by hand at the release gate (build issue 206, ruling 7).`;
}

// The first frame of a display-media stream, as a PNG in base64 with its size, read in the helper page of grabWindow.
const GRAB = `(async () => {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  const [track] = stream.getVideoTracks();
  try {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    const { value: frame } = await reader.read();
    const width = frame.displayWidth;
    const height = frame.displayHeight;
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d').drawImage(frame, 0, 0);
    frame.close();
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const url = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
    return { data: url.slice(url.indexOf(',') + 1), width, height };
  } finally {
    track.stop();
  }
})()`;

// The helper's empty page, on the app's scheme, which the app registers as secure (app/main/protocol.js), since a
// page asks for a display-media stream only in a secure context.
const HELPER = 'app://capture/';

// The picture of one window with its title bar, in Electron's main process, for captureWindow, which gives it the
// app's own source. A hidden page in a session of its own asks for a display-media stream, and the session's handler
// answers with that one source, so the stream is of that window alone, and the page reads its first frame. The app's
// own session, which denies every permission, is not touched. The helper's session serves the helper's empty page
// and lets no other request through, and gives the media permission to the helper's page alone.
async function grabWindow(electron, source) {
  const s = electron.session.fromPartition('screens-capture');
  const helper = new electron.BrowserWindow({ show: false, skipTaskbar: true, focusable: false, webPreferences: { session: s, backgroundThrottling: false } });
  const own = (wc) => wc === helper.webContents;
  if (!s.protocol.isProtocolHandled('app')) s.protocol.handle('app', () => new Response('<!doctype html><title>capture</title>', { headers: { 'content-type': 'text/html' } }));
  s.webRequest.onBeforeRequest((details, done) => done({ cancel: details.url !== HELPER }));
  s.setPermissionRequestHandler((wc, permission, done) => done(own(wc) && permission === 'media'));
  s.setPermissionCheckHandler((wc, permission) => own(wc) && permission === 'media');
  s.setDisplayMediaRequestHandler((_request, done) => done({ video: source }));
  try {
    await helper.loadURL(HELPER);
    const { data, width, height } = await helper.webContents.executeJavaScript(GRAB, true);
    return { png: Buffer.from(data, 'base64'), width, height };
  } finally {
    helper.destroy();
  }
}

module.exports = { captureWindow, captureEachTheme, themeFile, THEMES, HEARD_MS, DRAWN_MS, grabWindow, notCapturedLine };
