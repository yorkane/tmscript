# Changelog

## 1.1.2 — 2026-12-18

- Support WNACG paginated gallery browsing URLs: `/{photos-index|photos-slide}-page-<1..999999>-aid-<N>.html`, optional trailing slash, query and hash.
- The panel submits the current page href unchanged (page number is not stripped; backend canonicalizes by album `aid`).
- Deduplicate thumbnail candidates by album `aid` across base/slide/page variants.
- Add `test/wnacg-pages.test.mjs` (5 tests); suite total 62 tests passing.
- UserScript header version 1.1.2.

## 1.1.1 — prior release

- Initial public repository import of WHC 页面投递: current-page panel, WNACG thumbnail buttons, e-hentai compact-list row buttons and e-hentai Thumbnail (`dm_t`) gallery buttons.
