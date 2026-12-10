# Security policy

Court Bundler is a free tool that works offline. This page says how to report a security problem and what to expect.

## How to report

Report a security problem privately through GitHub, on the repository's private reporting page: https://github.com/thodyu/court-bundler/security/advisories/new

Report it privately, never in a public issue. A flaw in the offline claim must not be disclosed in public before it is fixed.

## What counts

A security problem is any of these:

- any network call made by the app
- any document or data leaving the PC
- code running from a PDF
- a bypass of the live-use lock
- a tampered release zip

A wrong bundle, check or deadline is not a security problem. Report it with an issue form.

## Supported versions

Support covers the latest 0.x only. A fix goes into the latest 0.x release and into no other.

## Bounty

There is no bounty. Court Bundler is a free, non-commercial project.

## Reply time

You get a reply on a best effort basis, within 7 days. This is a best effort and not a promise, since the project has one maintainer.

## Never send a client document

Never send a client document, a client name, a case number or any other confidential detail, in a report or in any other way. Where you can, show the problem with a made-up document.

## How to check a download

Check a download before you open it. There are two checks, and you can make both.

The release holds the zip and a file `SHA256SUMS.txt`. The file has one line, the zip's SHA-256 fingerprint and its name. The zip's file name is the one on the release page, for example `Court.Bundler.0.1.0.Windows.zip`, since GitHub turns the spaces of a file's name into dots. In PowerShell, in the folder that holds the zip, run this, with that file name in place of the words in the angle brackets, and compare the result with the line in `SHA256SUMS.txt`:

```
(Get-FileHash -Algorithm SHA256 <the zip's file name>).Hash.ToLower()
```

The two must be the same. The command prints small letters, as `SHA256SUMS.txt` has them.

The release also holds an attestation, a signed record made by GitHub that this repository's release workflow built the zip. With the GitHub command line tool, run this in the folder that holds the zip:

```
gh attestation verify <the zip's file name> -R thodyu/court-bundler
```

It prints a verification that succeeded, or an error. If either check fails, do not open the zip, and report it as a tampered release zip.
