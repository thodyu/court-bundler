# Fonts

Every font in the app or in one of the build's prototypes, with its licence. A font entered a prototype only after it was recorded here, and only under a licence that allows embedding in an app (see `PRODUCT.md`). The build's prototypes (the six brand characters, the three interface layouts and the logo directions) are not in this repository, so the font files they held are not in it either, and the first table below is the record of the fonts they tried.

Each font was downloaded on 7 December 2026 as the raw files of the `ofl/` folder of github.com/google/fonts, and its `OFL.txt` was read before use. The prototypes' pages loaded them with `@font-face` from local files, with no CDN and no Google Fonts link.

The app ships one font, Geist. `app/renderer/fonts/geist/` holds `Geist[wght].ttf` and its `OFL.txt`. `app/renderer/tokens.css` loads it with `@font-face` from that file, the app serves it on `app://ui/`, and the licences screen and `THIRD_PARTY_NOTICES.txt` list it with its licence.

| Font | Used in | Licence | Source URL |
|---|---|---|---|
| Source Serif 4 | A | SIL Open Font Licence 1.1 | https://github.com/google/fonts/tree/main/ofl/sourceserif4 |
| Source Sans 3 | A | SIL Open Font Licence 1.1, Reserved Font Name "Source" | https://github.com/google/fonts/tree/main/ofl/sourcesans3 |
| IBM Plex Mono | A | SIL Open Font Licence 1.1, Reserved Font Name "Plex" | https://github.com/google/fonts/tree/main/ofl/ibmplexmono |
| Plus Jakarta Sans | B | SIL Open Font Licence 1.1 | https://github.com/google/fonts/tree/main/ofl/plusjakartasans |
| JetBrains Mono | B | SIL Open Font Licence 1.1 | https://github.com/google/fonts/tree/main/ofl/jetbrainsmono |
| Public Sans | C | SIL Open Font Licence 1.1 | https://github.com/google/fonts/tree/main/ofl/publicsans |
| EB Garamond | D | SIL Open Font Licence 1.1 | https://github.com/google/fonts/tree/main/ofl/ebgaramond |
| Geist | E, E1, E2, E3, L1, L2, L3, L4, L5, the logo, the app | SIL Open Font Licence 1.1 | https://github.com/google/fonts/tree/main/ofl/geist |
| Alegreya Sans | F | SIL Open Font Licence 1.1 | https://github.com/google/fonts/tree/main/ofl/alegreyasans |

A to F are the six brand characters of the build's prototypes, which are not in this repository: A was the calm one, B the modern one, C the institutional one, D the publisher's, E the instrument and F the warm one. E1, E2 and E3 were the three interface layouts in character E, which loaded Geist from the same font file. L1, L2, L3, L4 and L5 were the five logo directions, and the logo is the one the maintainer picked from them, whose public files are in `docs/logo/`. The wordmark of each was set in Geist. `test/tools/svg.test.js` fails when an SVG file of `docs/logo/` names another font or another font file.

The files are used as they were downloaded. A font with a Reserved Font Name that is changed (subset, for example) must take a new name under clause 3 of the licence, so a build that subsets Source Sans 3 or IBM Plex Mono renames them first.

## Pinned files

Every font file in the repository's tree has one row here: its path from the repository's top folder, its SHA-256, and the commit of github.com/google/fonts whose file has that hash. The tree is every folder but `node_modules` and a folder whose name starts with a dot. `test/docs/fonts.test.js` fails when a font file has no row, when a row's hash differs from the file, when a row names a file that is not there, and when a row does not parse. It does not check the commit, since no copy of google/fonts is in this repository.

The commit in a row is the oldest commit of google/fonts, among those that touch the file's path in its `ofl/` folder, at which the file's Git blob hash equals the blob hash of the file here. It was found on 7 December 2026 through the GitHub API. Where no commit of google/fonts can be found whose file matches, the last cell says `No commit of google/fonts found` and the row keeps the hash. On that day every file had one.

| File | SHA-256 | Commit of google/fonts |
|---|---|---|
| `app/renderer/fonts/geist/Geist[wght].ttf` | `73894e0448cae90a92b6c2f8732b7bb9acb7b94c418bff559dad4a18e1de9659` | `87a44ad3d4535f7b3a5a715a08e8944f144afd06` |
