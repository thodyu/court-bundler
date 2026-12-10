# Contributing to Court Bundler

Court Bundler is a free tool for small Singapore litigation firms. This guide says how to help. By taking part, you agree to follow the [code of conduct](CODE_OF_CONDUCT.md). To build the app and run its tests from source, read the [building guide](docs/building.md).

## Issues are welcome

Open an issue for a bug, a wrong rule, a missing check or an idea. To report a wrong rule, name the rule ID. Never attach a real bundle or a real document to an issue, since an issue is public.

## How fast we answer

The maintainer answers issues on a best-effort basis. There is no promised time, and an issue may get no answer.

## A pull request follows an issue

Open an issue first, and wait until the maintainer has agreed it. A pull request for work the maintainer has not agreed may be closed without a review, however good it is. Link the issue in the pull request.

## What needs approval first

Rule changes, new packages and anything that touches the network block need the maintainer's explicit approval on the issue before you write any code:

- A rule change is any change to a check, a deadline or a rule the app cites from the Rules of Court or the Practice Directions.
- A new package is any new entry in `package.json` or any new version of one.
- The network block is the app's promise that it makes no network call, so anything that could make one needs approval.

A comment on the issue from the maintainer that says yes is the approval. A pull request that makes one of these changes without it is not merged.

## CI must pass

CI must pass before a pull request is merged. Run the same checks by hand first, as the building guide describes.

## Your contribution is under Apache 2.0

Court Bundler is under the Apache License 2.0. A contribution comes in under section 5 of that licence, which says that a contribution you submit on purpose is under the licence's terms with no further condition. You sign no separate agreement.

## Synthetic data only

Use no real matter, party, document or firm detail in any test or fixture, and none in an issue or a pull request. Every test case and fixture is synthetic, written from public court forms and Practice Directions. A change that adds a real detail is not merged.

## Build issue numbers

Build issue numbers refer to the private record of the build before 0.1.0, not to this repository's issues.

A number such as the one in a test's comment, in `CODING_STANDARDS.md` or in an old commit message is from that record. Do not look for it among this repository's issues.
