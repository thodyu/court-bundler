<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo/readme-header-dark.png">
  <img src="docs/logo/readme-header.png" alt="Court Bundler">
</picture>

free, open-source and offline court bundles for Singapore litigation

[![Licence](https://img.shields.io/github/license/thodyu/court-bundler)](LICENSE) [![Latest release](https://img.shields.io/github/v/release/thodyu/court-bundler)](https://github.com/thodyu/court-bundler/releases/latest) [![CI](https://github.com/thodyu/court-bundler/actions/workflows/ci.yml/badge.svg)](https://github.com/thodyu/court-bundler/actions/workflows/ci.yml)

Court Bundler is a free tool, not legal advice. Check every bundle, exhibit set and date before you file. It has no tie to the Singapore courts or the judiciary. The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.

![Check report of Court Bundler on the demo matter's broken bundle: five lines fail and seven need a lawyer, with the first failing line and the court rule behind it open on the right.](docs/screenshots/check-report.png)

## Download for Windows

[Download Court Bundler for Windows](https://github.com/thodyu/court-bundler/releases/latest) from the latest release. It needs a Windows 11 PC, and it needs no installer. Its files include `Court.Bundler.0.1.0.Windows.zip` and `SHA256SUMS.txt`. The second holds the fingerprint of the first, for anyone who wants to check the download. The [security policy](SECURITY.md) says how.

The zip is not signed, so Windows may ask you to confirm the first start. The steps further down say what each message means.

## What it does

- **Builds court bundles.** From a folder of case documents, it builds the bundle a court requires: ordering, an index in the court's form, page numbers in the required place, bookmarks, volumes and file limits.
- **Builds affidavit exhibit sets.** From an affidavit and its exhibits, it marks and divides the exhibits into one set.
- **Checks before you file.** It checks a bundle or an affidavit against the Practice Directions and lists what it finds, each line with the court rule behind it, or a note that it is the app's own check.

## Why it is safe

A firm should not have to take this on trust. Each of these four points comes with a way to check it yourself.

### Offline

The app makes no network call at any point. Documents never leave the firm's machines.

**Check it yourself.** Switch the PC's network off, or pull the cable, and use the app: it works the same. Open the Data panel, which shows where the app keeps its files, lists the files it wrote for the matter and lists each request the app cancelled, with its address, and counts each call it stopped. Your IT contractor can read the block in `app/main/net-block.js` and run the app under `tools/net-watch.ps1`, which watches the app's connections while it runs and fails on one to an address outside the PC. The [building guide](docs/building.md) gives the command.

### No AI

The app runs no model, local or remote. It is rules and document mechanics only.

**Check it yourself.** Open `package.json`: the app's two packages are `pdf-lib` and `pdfjs-dist`, which read and write PDFs. It runs on Electron. The Licences screen lists every part that ships with the app. `THIRD_PARTY_NOTICES.txt` holds the licences of its packages and fonts. Electron's licence and Chromium's credits are on the Licences screen too, and in the zip as `LICENSE` and `LICENSES.chromium.html` beside `Court Bundler.exe`. The checks are plain code in `engine/check`, which anyone can read.

### A lawyer decides

The app proposes. It gives no legal advice. A check line that rests on a court rule names the rule and its paragraph, and a line that needs judgement says "needs a lawyer". A deadline stays a proposal until a lawyer confirms it, and the app records who confirmed it. The deadline proposer stays in demo mode behind the live-use lock, and this release has no screen that lifts it.

**Check it yourself.** Run a check in the app and open any line. It shows its rule ID, its paragraph and the rule's own words, or says that it is Court Bundler's own check and rests on no court rule. On the Deadlines screen, each date shows the rule it comes from, and a confirmed date shows who confirmed it. `REFERENCES.md` lists the sources.

### Synthetic data only

Every test case and fixture is synthetic, written from public court forms and Practice Directions. No real matter, party, document or firm detail enters this repository.

**Check it yourself.** Open the `fixtures/` folder. `fixtures/generate` writes each fixture from a seed and invented content, and `fixtures/hash-pin` checks the files it can against `fixtures/hashes.json`. The demo matter in the zip is made from those fixtures by `tools/demo-reset`. The [contributing guide](CONTRIBUTING.md) bars a real detail from every test, fixture, issue and pull request.

## For a person with no developer tools

This section is for a Windows 11 PC with nothing extra installed. You need no Node, no Git and no command window. You download one file, `Court.Bundler.0.1.0.Windows.zip`, and beside it `SHA256SUMS.txt`, which holds the zip's fingerprint for anyone who wants to check it.

### Start the app

1. Right-click `Court.Bundler.0.1.0.Windows.zip` and choose **Extract All**, then **Extract**. Windows makes a folder with the same name beside the zip, and opens it.
2. If the folder does not open by itself, double-click it.
3. Double-click `Court Bundler.exe`. A window called Court Bundler opens.

Keep `Court Bundler.exe` in its folder. It needs the files beside it.

### What Windows may show the first time

Court Bundler is not signed with a code-signing certificate, so Windows cannot tell who made it. Two things can happen when you first double-click it.

- **"Windows protected your PC".** This is SmartScreen. It shows when the zip came from a browser or an email. Choose **More info**, then **Run anyway**. A zip copied from a USB stick usually does not bring this message up.
- **Smart App Control.** Some new Windows 11 PCs have Smart App Control turned on. It blocks an app that is not signed, and it has no way to let one app through. On such a PC, either run Court Bundler on another PC, or turn Smart App Control off: open **Windows Security**, choose **App & browser control**, then **Smart App Control settings**, and choose **Off**. Ask whoever looks after the PC before you change this setting.

### Open the demo

The extracted folder holds `Court Bundler demo`, a demo matter made of synthetic documents. In the app, choose "Choose matter folder" and pick `Court Bundler demo\matter`, the folder that holds the demo's folders, such as `state-agreed` and `aff-state-11`.

Two documents of the demo, `doc-21.pdf` and `doc-25.pdf` in `state-agreed`, are scanned pages. A tool called Poppler draws them, and what it writes depends on its version. So a zip built on another PC can hold these two files with other bytes than the zip of the release.

### Reset the demo

Close the app. Delete the `Court Bundler demo` folder. Then double-click the zip to look inside it, and drag `Court Bundler demo` from the zip into the folder that holds `Court Bundler.exe`. The demo is now as it was at the start.

### Where the app keeps its data

- Each matter folder holds the app's records in `.court-bundler` and what the app builds, such as bundles and check reports, in `court-bundler-output`.
- The folder above a matter folder holds the firm's users and the non-court days a lawyer has added to the firm calendar. In the demo they are the users in `Court Bundler demo\.court-bundler\users`, and, once a lawyer adds a non-court day, the calendar in `Court Bundler demo\.court-bundler\calendar`.
- On the PC, the app keeps its own files under `%LOCALAPPDATA%\CourtBundler`: a cache that makes a matter quicker to open in `%LOCALAPPDATA%\CourtBundler\cache`, the diagnostic log in `%LOCALAPPDATA%\CourtBundler\logs`, the window's own data in `%LOCALAPPDATA%\CourtBundler\electron` and temporary files in `%LOCALAPPDATA%\CourtBundler\tmp`. To open that folder, type `%LOCALAPPDATA%\CourtBundler` into the address bar of File Explorer and press Enter.
- There is no installer. To remove the app, delete the extracted folder and `%LOCALAPPDATA%\CourtBundler`.

## For a developer

To set up Court Bundler from source, run its demo and run its tests and tools, read the [building guide](docs/building.md). To help with the code, read the [contributing guide](CONTRIBUTING.md). Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md).

## A public preview

Court Bundler 0.1.0 is a public preview. This is what that means today.

### For real matters

The bundle builder, the exhibit set and the check report are for real matters, with a person checking every output before it is filed.

### Demo only

The deadline proposer is demo only. It stays in demo mode until a lawyer at your firm has read these rules of the Rules of Court 2021 at source: O 3 r 3, O 3 r 2(4)(e), O 3 r 4(3), O 6 rr 5, 6, 7 and 12, O 7 r 8 and O 28 r 12(11), the definition of "non-court day" and the calendar. The lawyer also confirms that the app's rule table matches them. This release has no screen that lifts the live-use lock. Do not rely on its dates. The demo matter in the zip is made of synthetic documents.

### What comes next

Supreme Court bundles, Family Justice Courts bundles and Syariah Court exhibits are named next steps, not part of this release. So are a screen that lifts the live-use lock and code signing, which would stop Windows asking you to confirm the first start.

## Report a problem

Open an issue with the form that fits. Each form asks first for your word that you have shared no client document, name, case number or other confidential detail, since an issue is public.

- [A bundle or exhibit set is wrong](https://github.com/thodyu/court-bundler/issues/new?template=1-bundle-wrong.yml)
- [A check is wrong or missing](https://github.com/thodyu/court-bundler/issues/new?template=2-check-wrong.yml)
- [A deadline is wrong](https://github.com/thodyu/court-bundler/issues/new?template=3-deadline-wrong.yml)
- [Something else](https://github.com/thodyu/court-bundler/issues/new?template=4-something-else.yml)

For a security problem, such as a network call the app should not make, do not open an issue. Read the [security policy](SECURITY.md), which says how to report it in private.

## Disclaimer

Court Bundler is free software under the Apache License 2.0. It is provided as it is, with no warranty (section 7 of that licence), and its contributors are not liable for damages from its use (section 8). It gives no legal advice. Court Bundler is meant for use by, or under the supervision of, a Singapore-qualified lawyer. Every date and every check it shows is a proposal, which a lawyer at your firm confirms against the Rules of Court and the Practice Directions before anyone relies on it. To report a wrong rule, open an issue on the Court Bundler repository on GitHub and name the rule ID.

The app shows the same words at the foot of every screen and of every check report.

Where the Rules of Court 2021 or the Practice Directions allow two readings, the app takes the one that never makes a user late or under-estimate a cost. It flags the date or the line `confirm`, says which reading it took and why, and quotes the rule.

## Licence

Court Bundler is licensed under the Apache License 2.0. See `LICENSE` and `NOTICE`. The packages and fonts that are other people's software are listed in `THIRD_PARTY_NOTICES.txt`. Electron's licence and Chromium's credits are on the Licences screen.

Court Bundler is maintained by `thodyu`.
