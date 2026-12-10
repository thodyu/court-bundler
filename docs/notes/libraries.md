# Library and tool notes

Where a library or tool at its pinned version does something other than the spec's reading of it, or other than one would expect. The spec's "Library and tool calls" paragraph says the names in it were not checked against the pinned versions. This file records what the tickets found when they did.

Each entry has the same parts:

- **Version.** The version it was checked on.
- **What one would expect.**
- **What it does.**
- **Where in the code that matters.**
- **Check.** A test or a command that shows it.

An entry is checked against the installed version, never from the network.

## npm

**Version.** 11.16.0. The repository does not pin npm (`package.json` pins only Node, in `engines`), so this is the version the entry was checked on.

**What one would expect.** The `path` field in `npm ls --json --long` is the folder a package sits in, so a tool can read the package's files from it.

**What it does.** npm masks text that looks like a UUID in the paths it prints and writes `***` in its place. A path through a folder whose name holds a UUID then names no folder on disk. This happened: a session's scratchpad path holds a UUID, `npm ls --json --long` printed `***` inside `path`, and the first clean-clone run of `tools/check-licences` failed with a missing file. The name, the version and the shape of the tree in the output are right. Only the printed path is not.

`npm ls --omit=dev --all --json`, the form `tools/check-licences` runs, prints no `path` at all in 11.16.0. A tool must not read one either way. A read of `path` fails on every machine with that output, and with `--long` it fails on a machine whose folder names hold a UUID.

**The rule.** A tool never takes a path from npm's output. It takes names and versions from the output, and finds a package on disk from `node_modules` and the lockfile.

**Where in the code that matters.**

- `collectShipped` in `tools/lib/licences.js`. It reads only `name`, `version`, `missing` and the nested `dependencies` of each node. It finds the folder the way Node finds a module: from the parent's folder up to the root, taking the first `node_modules/<name>` whose `package.json` has that version.
- `readTree` in `tools/check-licences`. It passes npm's output, or the file given to `--ls`, to `collectShipped` and uses nothing else from it.
- `tools/check-publish-age`, `tools/lib/age.js` and `tools/lib/npm.js` read no path from npm. `check-publish-age` takes names and versions from `package-lock.json`, and its only npm call is `npm view <name> time --json`, which returns publish times. `runNpm` returns npm's stdout and nothing more.

A new tool that needs a package's folder follows `collectShipped`. A new tool that runs npm takes names, versions and times from its output.

**Check.** `test/tools/npm-paths.test.js`. Its header says what each case does. A line that reads `node.path` in `collectShipped` turns three of the nine tests the file runs red (its seven top-level tests and the two parts of the last one).

To see the masking, run `npm ls --omit=dev --all --json --long` in a folder whose name holds a UUID. It reads the disk and makes no registry call.

## pdf.js

**Version.** `pdfjs-dist` 6.4.299, pinned in `package.json`. The code imports `pdfjs-dist/legacy/build/pdf.mjs` in plain Node, through `engine/check/pdf.js`, the one place that opens a document. The checks of points 1 to 6 run in `test/check/pdf-js.test.js`, through that file, except the import and the data rule of point 3, which they reach with pdf.js directly. Point 7 cites a test of `test/check/decode-cap.test.js`.

**1. A document has no `destroy()`.**

- *What one would expect.* `PDFDocumentProxy.destroy()` closes the document, as it did in older releases.
- *What it does.* The proxy has no `destroy`. The loading task has one, and `doc.loadingTask` is that task.
- *Where.* `closePdf` in `engine/check/pdf.js` calls `doc.loadingTask.destroy()`. Every reader closes through it.
- *Check.* "a document has no destroy, the loading task has, and closePdf ends the task".

**2. Importing it warns when the canvas package is missing.**

- *What one would expect.* An import is silent.
- *What it does.* With the optional `@napi-rs/canvas` not installed, which is the case the repository ships, the import calls `console.warn` three times: it cannot load the package, and it cannot polyfill `DOMMatrix` or `Path2D`. Reading text, outlines and page counts needs none of them.
- *Where.* `pdfjs()` in `engine/check/pdf.js` holds those lines back for the length of the import.
- *Check.* "importing pdf.js warns through console.warn when its canvas package is missing, and pdfjs() holds those lines back". It imports in a child process, since a module imports once.

**3. It takes a `Uint8Array` only, and takes it over.**

- *What one would expect.* `getDocument({ data })` takes any byte array and leaves it be, and a Node `Buffer` is one.
- *What it does.* A `Buffer` is refused ("Please provide binary data as `Uint8Array`, rather than `Buffer`"). A `Uint8Array` is detached when the document opens, so its `byteLength` reads 0 afterwards. The bytes are gone from the caller's side.
- *Where.* `openPdf` in `engine/check/pdf.js` hands pdf.js a copy (`new Uint8Array(data)`). `loadPdf` in `engine/exhibits/inputs.js` hashes `bytes` after pdf.js has opened them, and that is right only because of the copy. A caller that wants the bytes after opening must still not pass pdf.js its own array.
- *Check.* "pdf.js takes its data as a Uint8Array only and detaches it, so openPdf hands it a copy".

**4. It reads a stream's filters more widely than the spec's text and pdf-lib do.**

- *What one would expect.* A content stream is read by `/Filter` and `/DecodeParms`, under the full filter names, and a filter pdf.js does not know stops it.
- *What it does.* It reads `/F` before `/Filter`. It accepts the short names (`/Fl`). It decodes `/BrotliDecode`. It passes a `/Crypt` or a name it does not support on with the data as it is, so a Flate layer after one is still decoded. It reads nothing after an image filter (`/DCTDecode`, `/JPXDecode`), so a page behind one has no text.
- *Where.* The scan that caps what a source can decode, `filterKeys`, `layerDict`, `FULL`, `DECODED` and `IMAGE_FILTERS` in `engine/check/decode-cap.js`, counts under the reading pdf.js has, since a stream that pdf.js decodes and the scan does not count passes the cap. `test/check/decode-cap.test.js` tests the scan's model (cases B2, B3, R3, P1).
- *Where, the predictor.* Its `PredictorStream` reads `/BPC` before `/BitsPerComponent`, takes any `/Colors` and `/Columns`, writes a whole row for a short last row and gives an empty stream for a predictor it does not know, so the scan, the page cap and the paint check undo a predictor through `engine/check/predictor.js`, a port of it (build issue 52), checked against pdf.js in `test/check/predictor.test.js`.
- *Check.* "a content stream is read by its /F before its /Filter, by a short filter name, as Brotli, and past a /Crypt or a name pdf.js does not support, and nothing is read after an image filter". It reads each shape with pdf.js itself.

**5. A bad content stream does not throw.**

- *What one would expect.* A page whose content stream cannot be decoded or parsed fails to read.
- *What it does.* `getTextContent` returns a page with no text. A stream that is not Flate under `/Filter /FlateDecode`, and operators that make no sense, both do this.
- *Where.* `checkBody` in `engine/exhibits/inputs.js` refuses a body when reading a page (`readBodyPage`) throws. The paint walk in `readBodyPage` can throw too, but pdf.js alone does not throw on a real file, so the tests of that refusal stand in for a reader that throws.
- *Check.* "a content stream pdf.js cannot decode, or cannot parse, gives a page with no text and throws nothing".

**6. An empty user password opens a file and reads it.**

- *What one would expect.* A file with a password cannot be read without it.
- *What it does.* A file encrypted under an empty user password opens with no password and gives its text. Only a file with a user password throws, and it is a `PasswordException`.
- *Where.* `refuseStreamsOverCap` in `engine/check/decode-cap.js` finds `/Encrypt` before pdf.js opens a file, and `loadPdf` asks pdf-lib `isEncrypted` behind it (see pdf-lib, point 3), since the exception alone would let the empty-password file through.
- *Check.* "a file encrypted under an empty user password opens with no password and gives its text, and one under another password throws a PasswordException". `test/check/decode-cap.test.js` has the refusals.

**7. It reads a cross-reference stream by its `/W`, whatever its `/Type`.**

- *What one would expect.* Only a stream whose `/Type` is `/XRef` is read as a cross-reference stream.
- *What it does.* At `startxref` it reads a stream by its `/W` entry, with or without a `/Type`. An encrypted file whose cross-reference stream has no `/Type` is still seen as encrypted, and opens with the empty password.
- *Where.* `engine/check/decode-cap.js` reads `/Encrypt` from a stream that holds `/W`, whatever its `/Type` (K1 of build issue 23), so such a file is refused as password-protected before pdf.js opens it.
- *Check.* `test/check/decode-cap.test.js`: "K1: an encrypted PDF whose cross-reference stream has no /Type, which pdf.js reads by its /W, is refused as password-protected before pdf.js opens it". It shows pdf.js opening the file with the empty password.

## pdf-lib

**Version.** 1.17.1, pinned in `package.json`. The checks run in `test/check/pdf-lib.test.js`.

**1. `load` keeps views onto a `Buffer`.**

- *What one would expect.* `PDFDocument.load(bytes)` copies the bytes it needs, so the caller's array is free to change.
- *What it does.* Given a `Buffer`, a loaded document's streams stay views onto it, since `Buffer#slice` does not copy. A later change to the `Buffer` reaches the next `save()`. Given a `Uint8Array`, it copies, and a change does not reach it. `load` never changes the input.
- *Where.* `mergeDocuments` in `engine/bundle/output.js`, `loadPdf` in `engine/exhibits/inputs.js` and `plan.js` load the bytes they hold (files read with `fs.readFileSync` are Buffers), and no code in `engine/` or `app/` writes into those bytes afterwards. Compare or hash the bytes before a load if anything might, and pass a `Uint8Array` copy to give the document its own.
- *Check.* "load keeps views onto a Buffer it is given, so a later change to the Buffer reaches save, and copies a Uint8Array".

**2. A standard font throws on a character outside WinAnsi.**

- *What one would expect.* The character is left out, drawn as a box or drawn as `?`.
- *What it does.* `drawText`, `widthOfTextAtSize` and `encodeText` throw `WinAnsi cannot encode "<character>" (0x....)`. Latin-1 and the extra characters of WinAnsi (curly quotes, the euro sign) draw.
- *Where.* `undrawable` in `engine/exhibits/sheets.js` finds the character first, so a name is refused before the build and never reaches `drawText`. The test renderers (`test/bundle/renderer.js`, `test/report/renderer.js`) replace the character with `?` themselves, which is theirs, not pdf-lib's. The real renderer is Chromium's `printToPDF`, with a glyph probe.
- *Check.* "the standard fonts throw on a character outside WinAnsi, from drawText, widthOfTextAtSize and encodeText alike".

**3. Its encrypted-file error loses its class.**

- *What one would expect.* `load` of an encrypted file throws an `EncryptedPDFError`, and `error.name` or `instanceof` says so.
- *What it does.* The error is built as an ES5 subclass of `Error`. It is a plain `Error`, with `name` `Error`, and `instanceof EncryptedPDFError` is false. A load with `ignoreEncryption: true` succeeds and `isEncrypted` is then true.
- *Where.* `loadPdf` in `engine/exhibits/inputs.js` loads with `ignoreEncryption` and asks `pdf.isEncrypted`. A test of the error's name never matches.
- *Check.* "load throws a plain Error for an encrypted file, so isEncrypted on a document loaded with ignoreEncryption is how a file is asked". `test/check/decode-cap.test.js` has "behind the scan, an encrypted PDF that pdf.js opens with an empty password is still refused".

**4. Its stream decoders are narrower than pdf.js.**

- *What one would expect.* The decoders read what pdf.js reads (see pdf.js, point 4).
- *What it does.* `decodePDFRawStream` reads `/Filter` only, never `/F`. It takes the full names only, so `/Fl` throws "stream encoding not supported". It has no `/BrotliDecode`. It undoes no predictor: `/DecodeParms` with a `/Predictor` gives back the predicted rows as they were stored.
- *Where.* `engine/check/decode-cap.js` maps the short names to the full ones and reads the filters under the keys of each reader (`filterKeys`), counts Flate as pdf.js decodes it with a port of pdf.js's own Flate loop (`engine/check/flate-count.js`, build issue 34) and Brotli with Node's zlib, and undoes the predictor itself with `unpredict` from `engine/check/content.js`. The page cap counts each stream through the same layers as the scan, under both readings, and takes the most.
- *Check.* "the decoders take full filter names only, read /Filter and not /F, have no Brotli and undo no predictor".

**5. A dictionary it cannot parse becomes an invalid object.**

- *What one would expect.* `load` throws on a stream dictionary it cannot read, or reads it as pdf.js does.
- *What it does.* For a key that is not a name (`<< 0 /Filter /FlateDecode >>`) or a bare word as a value, `load` logs "Trying to parse invalid object", keeps the object as a `PDFInvalidObject` and does not throw. The stream is no stream to pdf-lib, and pdf.js skips the bad key and reads the stream.
- *Where.* The scan in `engine/check/decode-cap.js` parses dictionaries with pdf-lib's parser, and refuses a file as one that cannot be read, before pdf-lib loads it or pdf.js opens it, when that parser cannot parse the dictionary after an object header (a stream's or not) or after `trailer`, or when the objects it parses nest past `MOST_NESTED` (256 levels), or when a name it parses has a lower-case hex digit in a `#` escape (`/E#6ecrypt`), which pdf.js decodes and pdf-lib does not (build issue 33). A known limit: bytes that hold `obj<<` or `trailer<<` followed by text pdf-lib cannot parse, as a stream's bytes can, refuse the file too, since the scan cannot tell them from a real header or trailer. After `obj<<` the file is read when that text runs to the end of the file, and after `trailer<<` it is refused there too.
- *Check.* "a stream whose dictionary has a key that is not a name, or a bare word as a value, loads without throwing and keeps that object as an invalid one, not a stream, which pdf.js reads".

**6. `save()` adds a page to a document with none.**

- *What one would expect.* A document with no pages saves with no pages.
- *What it does.* `save()` adds a blank page to a document that has none, unless it is given `addDefaultPage: false`.
- *Where.* The build checks that the cover and the index each took the page count they should. `test/bundle/build.test.js` ("a cover that takes no page stops the build") saves a renderer's empty document with `addDefaultPage: false` to make a cover of no pages.
- *Check.* "save adds a blank page to a document with none unless it is told not to".

**7. Its date setter writes UTC.**

- *What one would expect.* `setCreationDate` and `setModDate` write the date as the caller means it.
- *What it does.* They write the instant in UTC (`D:20260831160000Z`), so 00:00 on 1 September in Singapore reads 16:00 the day before.
- *Where.* `setInfo` in `engine/bundle/output.js` writes `CreationDate` and `ModDate` as strings with Singapore's offset, so the dictionary reads the bundle date itself.
- *Check.* "the date setters write UTC, so a Singapore midnight reads as 16:00 the day before". `test/bundle/identity.test.js` ("the Info dates are 00:00 Singapore time on the bundle date") reads the bundle's dates back.

## Electron

**Version.** 44.5.1, pinned by `tools/electron-pin.json` (the zip's hash, `electron.exe`'s, and since build issue 233 the hash of the app's icon file and of `Court Bundler.exe` with that icon written into it). The checks below run only in that `electron.exe`, named by `CB_ELECTRON` and checked against the pin first, so `CI=1 npm test` skips them with a reason. Each one was run by hand in the pinned Electron when this file was written.

**1. `getLastWebPreferences()` leaves out settings that were set.**

- *What one would expect.* It reads back every `webPreferences` setting of a window.
- *What it does.* It gives `sandbox`, `contextIsolation`, `nodeIntegration` and `webSecurity`, and gives no `spellcheck` and no `devTools`.
- *Where.* `READ_BACK` and `unset` in `app/main/index-renderer.js`, used by `window.js` and `pdf-window.js` too, check only the four that come back. Spellcheck is off through the window setting and through `session.setSpellCheckerEnabled(false)`. The developer tools are off through `devTools: false`, no menu, and the shortcuts being dead.
- *Check.* `test/app/electron.test.js`: "T5.6 (a)" and "F8 of build issue 21", which reads that the developer tools do not open.

**2. Chromium looks up `wpad` on the network at start.**

- *What one would expect.* An app that makes no request makes no lookup.
- *What it does.* With the system's proxy settings, Chromium auto-detects a proxy: it asks DHCP for a PAC script and resolves `wpad` through the system's resolver. Those lookups leave the PC, though they carry no matter data.
- *Where.* `NO_PROXY` in `app/main/start.js`, the `no-proxy-server` switch, is appended before ready, and `beforeReady` refuses to start without it.
- *Check.* `test/app/main.test.js`: "beforeReady refuses to start without Chromium's no-proxy-server switch". In Electron, `test/app/electron.test.js`: "the net log of the whole run holds no URL request, no name lookup and no connect to a remote host".

**3. Every window makes an empty `<GUID>.tmp` in the temporary folder.**

- *What one would expect.* A window writes nothing outside the app's folders.
- *What it does.* Chromium makes one empty `<GUID>.tmp` in the folder `TEMP` names at start, for each window the app opens, and removes it when the window is destroyed. Setting `TMP` and `TEMP` in the main process before ready moves it.
- *Where.* `beforeReady` in `app/main/start.js` makes `%LOCALAPPDATA%\CourtBundler\tmp\` and sets `TMP`, `TEMP` and the `temp` path to it (ruled on build issue 22, F-E).
- *Check.* `test/app/electron-notes.test.js`: "Chromium makes an empty <GUID>.tmp in the folder TEMP names for a window and removes it when the window is destroyed". `test/app/main.test.js` has the setting.

**4. A load the session filter cancels leaves no URL request in the net log.**

- *What one would expect.* The net log, which spec T5.1 counts, holds a cancelled request for each load the filter refuses.
- *What it does.* A load cancelled by `webRequest.onBeforeRequest` never reaches the network service, so the net log has no URL request for it. The block log holds one entry.
- *Where.* `app/main/session.js` (the filter and the block log). The net log check (`tools/lib/net-log.js`) must count zero requests and the block log the refusals.
- *Check.* `test/app/electron.test.js`: "T5.6 (d)" and "the net log of the whole run holds no URL request".

**5. A navigation reaches fewer handlers than one would expect.**

- *What one would expect.* `will-navigate` is emitted for every navigation of the page.
- *What it does.* In Electron 44 a navigation to another origin emits `will-frame-navigate` first, and once that is prevented `will-navigate` is not emitted. Chromium refuses a navigation of an `app:` page to `file:` before either event.
- *Where.* `window.js` and `pdf-window.js` prevent in both `will-navigate` and `will-frame-navigate`.
- *Check.* `test/app/electron.test.js`: "T5.6 (b)". The `file:` refusal is seen only by the stand-in test in `test/app/shell.test.js`.

**6. `executeJavaScript` does not reach a sandboxed frame.**

- *What one would expect.* A frame of the page can be read and run in through the web contents.
- *What it does.* The credits frame has `sandbox=""` and runs in its own process. `frame.executeJavaScript` there gives "Script not run", and DevTools `DOM.getDocument` with `pierce` does not reach it. Only the debugger's auto-attach to the frame's own target does.
- *Where.* The credits frame of the licences screen (`app/renderer/index.html`, served by `app/main/protocol.js`), and the harness's read of it in `test/app/electron-main.js`.
- *Check.* `test/app/electron.test.js`: "the licences screen, through the page, lists the shipped packages, Electron's LICENSE and Chromium's credits".

**7. `printToPDF` writes its own dates.**

- *What one would expect.* The PDF carries no date, or the date of the build.
- *What it does.* It writes `CreationDate` and `ModDate` to the second, so two prints of one page 2.1 s apart differ in both.
- *Where.* `setInfo` in `engine/bundle/output.js` sets the final Info dictionary, so a bundle does not depend on when its index was printed.
- *Check.* `test/app/electron-notes.test.js`: "printToPDF writes a CreationDate and a ModDate of its own, to the second". `test/bundle/electron.test.js`: "T1.4 and T1.9 with printToPDF" builds twice in fresh processes, byte for byte the same.

**8. An empty `ELECTRON_RUN_AS_NODE` still runs it as Node.**

- *What one would expect.* An empty value is the same as no value.
- *What it does.* Set to an empty string, `ELECTRON_RUN_AS_NODE` still makes `electron.exe` run as Node: `process.type` is undefined and `require('electron')` is not found. The variable must be removed from the environment.
- *Where.* The harnesses that start Electron delete it, for example `test/app/electron.test.js`, `tools/lib/spike/electron.js` and `test/bundle/in-electron.js`.
- *Check.* `test/app/electron-notes.test.js`: "ELECTRON_RUN_AS_NODE set to an empty value still runs electron.exe as Node, and removed it runs as the browser process".

**9. The built-in PDF viewer in a sandboxed window needs more than its own origin.**

- *What one would expect.* A session filter that lets through the viewer's extension origin is enough for the viewer to render.
- *What it does.* The viewer's frame is `chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/`. With only `app:`, `devtools:` and `blob:` let through, the frame is cancelled and the window is blank. With the origin let through it loads and is still blank. It renders only when `chrome://resources/` is let through as well. Setting `plugins: true` makes no difference (build issue 22).
- *Where.* `app/main/session.js` lets through that one extension origin and that one `chrome:` host, and only for the viewer's own web contents. `app/main/pdf-window.js` makes the window that shows a built bundle.
- *Check.* `test/app/electron.test.js`: "the PDF window (ruled on build issue 22, D1): a bundle built from the page shows by its ID in the built-in viewer" reads the page count back, and "the PDF window refuses a navigation, a download, any other origin, and a file this run did not build, and the two origins the viewer needs only load in it".

**10. Shift+Tab into a date input stops first where an arrow key does nothing.**

- *What one would expect.* Shift+Tab into an `<input type="date">` stops on its last field, and Up then changes the date, as Tab into it stops on its first field and Up changes that.
- *What it does.* Tab stops on each of the three fields in turn, and Up on each changes the date and fires `input` and `change`. Shift+Tab stops four times: first on a stop where Up and Down do nothing and fire no event, then on the three fields from the last. Found on build issue 30 with a probe page in the pinned Electron, its keys sent with `sendInputEvent`.
- *Where.* `reorderMoment` in `test/app/screens-main.js` reaches the first date by Tab from the description before it, never by Shift+Tab. The focus tour there allows a date input up to four stops.
- *Check.* `test/app/screens-electron.test.js`: "the bundle screen's Order list by keyboard". Its date step went red when the harness reached the date by Shift+Tab, before build issue 30's harness fix.
