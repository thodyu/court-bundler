'use strict';

// The guard's own list of what the app's network block must have replaced (spec
// section 4.2, widened as ruled on build issue 6, F3), kept apart from the block's list in
// app/main/net-block.js so a function the block never covered is seen too. Each
// entry is [name, where the function is now, one call to it aimed at loopback].
// A call is made only when unblocked() finds nothing, as ruled on build issue 6, so a broken
// block fails a test without a call leaving the process.
//
// This file is loaded in a child process that has loaded the block first.

const LOOPBACK = 'http://127.0.0.1:9/';

const mod = (name) => require(`node:${name}`);
const proto = (name, cls) => mod(name)[cls].prototype;

// [name, () => the function now in place, () => a call aimed at loopback]
const NODE = [
  ['fetch', () => globalThis.fetch, () => fetch(LOOPBACK)],
  ['WebSocket', () => globalThis.WebSocket, () => new WebSocket('ws://127.0.0.1:9/')],
  ['http.request', () => mod('http').request, () => mod('http').request(LOOPBACK)],
  ['http.get', () => mod('http').get, () => mod('http').get(LOOPBACK)],
  ['https.request', () => mod('https').request, () => mod('https').request('https://127.0.0.1:9/')],
  ['https.get', () => mod('https').get, () => mod('https').get('https://127.0.0.1:9/')],
  ['http.Agent.createConnection', () => proto('http', 'Agent').createConnection, () => new (mod('http').Agent)().createConnection({ host: '127.0.0.1', port: 9 })],
  ['https.Agent.createConnection', () => proto('https', 'Agent').createConnection, () => new (mod('https').Agent)().createConnection({ host: '127.0.0.1', port: 9 })],
  ['http2.connect', () => mod('http2').connect, () => mod('http2').connect('http://127.0.0.1:9')],
  ['net.connect', () => mod('net').connect, () => mod('net').connect(9, '127.0.0.1')],
  ['net.createConnection', () => mod('net').createConnection, () => mod('net').createConnection(9, '127.0.0.1')],
  ['net.Socket.connect', () => proto('net', 'Socket').connect, () => new (mod('net').Socket)().connect(9, '127.0.0.1')],
  ['tls.connect', () => mod('tls').connect, () => mod('tls').connect(9, '127.0.0.1')],
  ['tls.TLSSocket', () => mod('tls').TLSSocket, () => new (mod('tls').TLSSocket)({ host: '127.0.0.1', port: 9 })],
  ['dgram.createSocket', () => mod('dgram').createSocket, () => mod('dgram').createSocket('udp4')],
  ['dgram.Socket.send', () => proto('dgram', 'Socket').send, () => new (mod('dgram').Socket)('udp4').send(Buffer.from('x'), 9, '127.0.0.1')],
  ['dgram.Socket.connect', () => proto('dgram', 'Socket').connect, () => new (mod('dgram').Socket)('udp4').connect(9, '127.0.0.1')],
  ['dgram.Socket.bind', () => proto('dgram', 'Socket').bind, () => new (mod('dgram').Socket)('udp4').bind(9, '127.0.0.1')],
  ['dns.lookup', () => mod('dns').lookup, () => mod('dns').lookup('127.0.0.1', () => {})],
  ['dns.lookupService', () => mod('dns').lookupService, () => mod('dns').lookupService('127.0.0.1', 9, () => {})],
  ['dns.resolve', () => mod('dns').resolve, () => mod('dns').resolve('127.0.0.1', () => {})],
  ['dns.resolve4', () => mod('dns').resolve4, () => mod('dns').resolve4('127.0.0.1', () => {})],
  ['dns.resolveTxt', () => mod('dns').resolveTxt, () => mod('dns').resolveTxt('127.0.0.1', () => {})],
  ['dns.reverse', () => mod('dns').reverse, () => mod('dns').reverse('127.0.0.1', () => {})],
  ['dns.Resolver.resolve4', () => proto('dns', 'Resolver').resolve4, () => new (mod('dns').Resolver)().resolve4('127.0.0.1', () => {})],
  ['dns.promises.lookup', () => mod('dns/promises').lookup, () => mod('dns/promises').lookup('127.0.0.1')],
  ['dns.promises.resolve4', () => mod('dns/promises').resolve4, () => mod('dns/promises').resolve4('127.0.0.1')],
  ['dns.promises.Resolver.resolve4', () => mod('dns/promises').Resolver.prototype.resolve4, () => new (mod('dns/promises').Resolver)().resolve4('127.0.0.1')],
  ['child_process.spawn', () => mod('child_process').spawn, () => mod('child_process').spawn('curl', [LOOPBACK])],
  ['child_process.spawnSync', () => mod('child_process').spawnSync, () => mod('child_process').spawnSync('curl', [LOOPBACK])],
  ['child_process.exec', () => mod('child_process').exec, () => mod('child_process').exec(`curl ${LOOPBACK}`)],
  ['child_process.execSync', () => mod('child_process').execSync, () => mod('child_process').execSync(`curl ${LOOPBACK}`)],
  ['child_process.execFile', () => mod('child_process').execFile, () => mod('child_process').execFile('curl', [LOOPBACK])],
  ['child_process.execFileSync', () => mod('child_process').execFileSync, () => mod('child_process').execFileSync('curl', [LOOPBACK])],
  ['child_process.fork', () => mod('child_process').fork, () => mod('child_process').fork('curl', [LOOPBACK])],
  ['child_process.ChildProcess.spawn', () => proto('child_process', 'ChildProcess').spawn, () => new (mod('child_process').ChildProcess)().spawn({ file: 'curl', args: ['curl', LOOPBACK] })],
  ['worker_threads.Worker', () => mod('worker_threads').Worker, () => new (mod('worker_threads').Worker)(`fetch(${JSON.stringify(LOOPBACK)})`, { eval: true })],
];

// Electron's own calls the block must have replaced, as { holder: [functions] },
// the holder named by its key in Electron's module. A session's are blocked on
// every session as it is made.
const ELECTRON_BLOCKED = {
  net: ['request', 'fetch', 'resolveHost', 'WebSocket'],
  shell: ['openExternal', 'openPath', 'showItemInFolder'],
  utilityProcess: ['fork'],
  app: ['setProxy', 'configureHostResolver', 'relaunch', 'setLoginItemSettings', 'setAsDefaultProtocolClient', 'setJumpList', 'setUserTasks'],
  session: ['fetch', 'resolveHost', 'preconnect', 'downloadURL', 'createInterruptedDownload', 'setProxy'],
  webContents: ['downloadURL'],
};

// Every other function-valued key, own or inherited (but Object's and
// EventEmitter's), of electron.net, electron.app, a session, the session module,
// shell, utilityProcess and a web contents in the pinned Electron, each left open by
// name, in groups that each give their reason. electron.test.js fails on a key
// that is on neither list, so an Electron update that adds one is seen.
const ELECTRON_ALLOWED = {
  // Reads whether the PC is online, from the system.
  net: ['isOnline'],
  // File calls on this PC, which the app makes none of. Like node:fs, which the
  // block does not replace either, each reaches the network only through a UNC
  // path, and paths.js refuses one from the page. openPath and showItemInFolder
  // are blocked because they hand a path or a URL to another program.
  shell: ['trashItem', 'beep', 'writeShortcutLink', 'readShortcutLink'],
  utilityProcess: [],
  app: [
    // the proxy for requests made without a session, read: with app's and the
    // session's setProxy blocked the app cannot name a PAC script URL for
    // Chromium to fetch
    'resolveProxy',
    // the app's life and its single instance
    'whenReady', 'isReady', 'quit', 'exit', 'focus', 'requestSingleInstanceLock', 'releaseSingleInstanceLock', 'hasSingleInstanceLock',
    // names, paths, versions and locales, read or set on this PC
    'getName', 'setName', 'getVersion', 'setVersion', 'getPath', 'setPath', 'getAppPath', 'setAppPath', 'setAppLogsPath', 'getLocale', 'getLocaleCountryCode', 'getSystemLocale', 'getPreferredSystemLanguages', 'setDesktopName', 'setAppUserModelId', 'setToastActivatorCLSID',
    // the GPU, the sandbox, accessibility and the processes' figures, on this PC
    'disableHardwareAcceleration', 'isHardwareAccelerationEnabled', 'disableDomainBlockingFor3DAPIs', 'getGPUFeatureStatus', 'getGPUInfo', 'enableSandbox', 'getAppMetrics', 'getAccessibilitySupportFeatures', 'setAccessibilitySupportFeatures', 'isAccessibilitySupportEnabled', 'setAccessibilitySupportEnabled',
    // Windows' own records of the app: recent documents, the jump list and
    // login items read, protocol handlers read or removed, badge, about and
    // emoji panels and file icons. A path given to one is read as node:fs reads
    // it, and paths.js refuses a UNC path from the page. The calls that name a
    // program for Windows to start are blocked (ruled on build issue 22, F-C).
    'addRecentDocument', 'clearRecentDocuments', 'getRecentDocuments', 'getJumpListSettings', 'getBadgeCount', 'setBadgeCount', 'getLoginItemSettings', 'isDefaultProtocolClient', 'removeAsDefaultProtocolClient', 'getApplicationInfoForProtocol', 'getApplicationNameForProtocol', 'setAboutPanelOptions', 'showAboutPanel', 'isEmojiPanelSupported', 'showEmojiPanel', 'getFileIcon',
    // a handler for a client certificate's password, which only a request the
    // block lets out could ask for
    'setClientCertRequestPasswordHandler',
  ],
  // Each makes a session, which is blocked as it is made.
  sessionModule: ['fromPartition', 'fromPath'],
  session: [
    // handlers and settings, which session.js sets or leaves
    'setPermissionRequestHandler', 'setPermissionCheckHandler', 'setDisplayMediaRequestHandler', '_setDisplayMediaRequestHandler', 'setDevicePermissionHandler', 'setUSBProtectedClassesHandler', 'setBluetoothPairingHandler', 'setCertificateVerifyProc', 'allowNTLMCredentialsForDomains', 'setUserAgent', 'getUserAgent', 'setSSLConfig', 'setDownloadPath', 'enableNetworkEmulation', 'disableNetworkEmulation', 'isPersistent', '_init',
    // what the session keeps on this PC, read or cleared
    'getCacheSize', 'clearCache', 'clearStorageData', 'flushStorageData', 'clearHostResolverCache', 'clearAuthCache', 'getBlobData', 'getStoragePath', 'setCodeCachePath', 'clearCodeCaches', 'clearData', 'getSharedDictionaryUsageInfo', 'getSharedDictionaryInfo', 'clearSharedDictionaryCache', 'clearSharedDictionaryCacheForIsolationKey',
    // the spellchecker, which session.js turns off
    'getSpellCheckerLanguages', 'setSpellCheckerLanguages', 'setSpellCheckerDictionaryDownloadURL', 'listWordsInSpellCheckerDictionary', 'addWordToSpellCheckerDictionary', 'removeWordFromSpellCheckerDictionary', 'setSpellCheckerEnabled', 'isSpellCheckerEnabled',
    // the proxy, read, reloaded or its connections closed: with the session's
    // and app's setProxy blocked the app cannot name a PAC script URL for
    // Chromium to fetch
    'resolveProxy', 'forceReloadProxyConfig', 'closeAllConnections',
    // preload scripts and extensions from this PC
    'registerPreloadScript', 'unregisterPreloadScript', 'getPreloadScripts', 'getPreloads', 'setPreloads', 'getAllExtensions', 'getExtension', 'loadExtension', 'removeExtension',
  ],
  webContents: [
    // loads and history, each load seen by the session's filter, and every
    // navigation of the app's window prevented (window.js)
    'loadURL', '_loadURL', 'loadFile', 'reload', 'reloadIgnoringCache', 'stop', 'isLoading', 'isLoadingMainFrame', 'isWaitingForResponse', 'canGoBack', 'canGoForward', 'canGoToOffset', '_canGoBack', '_canGoForward', '_canGoToOffset', 'goBack', 'goForward', 'goToIndex', 'goToOffset', '_goBack', '_goForward', '_goToIndex', '_goToOffset', 'clearHistory', '_clearHistory', '_getActiveIndex', '_getHistory', '_getNavigationEntryAtIndex', '_historyLength', '_removeNavigationEntryAtIndex', '_restoreHistory',
    // the page printed, captured or saved on this PC
    'print', '_print', 'printToPDF', '_printToPDF', 'getPrintersAsync', 'capturePage', 'savePage', 'saveVideoFrameAs', 'beginFrameSubscription', 'endFrameSubscription', 'startPainting', 'stopPainting', 'isPainting', 'invalidate', 'getFrameRate', 'setFrameRate',
    // script and messages between the main process and the page, and the
    // window.open handler, the app's own once window.js sets it
    'executeJavaScript', 'executeJavaScriptInIsolatedWorld', 'send', 'sendToFrame', '_sendInternal', '_sendToMainFrame', 'postMessage', 'insertCSS', 'removeInsertedCSS', 'sendInputEvent', 'setWindowOpenHandler', '_callWindowOpenHandler', '_windowOpenHandler', '_setNextChildWebPreferences', '_getPreloadScript', '_setOwnerWindow', '_init', '_setConsoleMessageObserved', 'setEmbedder', 'attachToIframe', 'detachFromOuterFrame', 'clone',
    // editing, selection and finding in the page
    'undo', 'redo', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'delete', 'selectAll', 'unselect', 'replace', 'replaceMisspelling', 'adjustSelection', 'centerSelection', 'insertText', 'scrollToTop', 'scrollToBottom', 'findInPage', 'stopFindInPage', 'copyImageAt', 'copyVideoFrameAt', 'showDefinitionForSelection', 'startDrag',
    // the developer tools, on this PC
    'openDevTools', 'closeDevTools', 'toggleDevTools', 'isDevToolsOpened', 'isDevToolsFocused', 'inspectElement', 'inspectServiceWorker', 'inspectSharedWorker', 'inspectSharedWorkerById', 'getAllSharedWorkers', 'setDevToolsWebContents', 'getDevToolsTitle', 'setDevToolsTitle', 'addWorkSpace', 'removeWorkSpace', 'getOrCreateDevToolsTargetId', 'enableDeviceEmulation', 'disableDeviceEmulation', 'takeHeapSnapshot',
    // the window's state and settings
    'getURL', 'getTitle', 'getType', 'getLastWebPreferences', 'getOwnerBrowserWindow', 'getProcessId', 'getOSProcessId', '_getProcessMemoryInfo', 'getMediaSourceId', 'isDestroyed', 'isCrashed', 'isFocused', 'isOffscreen', 'isBeingCaptured', 'isCurrentlyAudible', 'isAudioMuted', 'setAudioMuted', 'getUserAgent', 'setUserAgent', 'getZoomFactor', 'setZoomFactor', 'getZoomLevel', 'setZoomLevel', 'getZoomMode', 'setZoomMode', 'setVisualZoomLevelLimits', '_setVisualZoomLevelLimits', 'getBackgroundThrottling', 'setBackgroundThrottling', 'setIgnoreMenuShortcuts', 'setImageAnimationPolicy', 'isCaretBrowsingEnabled', 'setCaretBrowsingEnabled', 'getWebRTCIPHandlingPolicy', 'setWebRTCIPHandlingPolicy', 'getWebRTCUDPPortRange', 'setWebRTCUDPPortRange', 'focus', 'close', 'destroy', 'forcefullyCrashRenderer',
  ],
};

// The names of the entries whose function is not one the block made, named
// blocked.
function unblocked(list = NODE) {
  return list.filter(([, now]) => {
    const f = now();
    return typeof f !== 'function' || f.name !== 'blocked';
  }).map(([name]) => name);
}

module.exports = { NODE, LOOPBACK, unblocked, ELECTRON_BLOCKED, ELECTRON_ALLOWED };
