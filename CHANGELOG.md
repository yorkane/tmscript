# Changelog

## 1.3.0 — 2026-12-18

- Add a persistent per-origin localStorage submission ledger (`whc.submissions.v1`) keyed by gallery identity only: `wnacg:<aid>` (all page/slide variants share) and `ehentai:<gid>` (no e-h path token). Records hold status, timestamps, optional runId and short error code — no endpoint, token, full URL, body or headers.
- Write a synchronous `pending` claim before calling `GM_xmlhttpRequest`. Every attempted submission stays locked: `accepted`, `failed`, `unknown`, and stale `pending` after reload all block repeat clicks; no automatic retries or resubmission on any result.
- Persist locks across reloads and synchronize same-origin tabs via the `storage` event. The main panel, override action, and all WNACG/e-hentai thumbnail/row buttons share the ledger.
- Limits: localStorage is per browser and per origin (www.wnacg.com, wnacg.com and e-hentai.org are separate); clearing site data or another browser/device loses the lock. No cross-tab CAS (best-effort, backend idempotency remains final guard). If localStorage fails, a memory-only lock and visible warning are used until reload.
- Unconfigured prompts, canceled/invalid endpoint input and unsupported-page warnings send nothing and write no claim. The menu clear-endpoint action does not clear submission records.
- Add `test/persistence.test.mjs` (17 tests); suite total 79 tests passing. UserScript header version 1.3.0.

## 1.1.2 — 2026-12-18

- Support WNACG paginated gallery browsing URLs: `/{photos-index|photos-slide}-page-<1..999999>-aid-<N>.html`, optional trailing slash, query and hash.
- The panel submits the current page href unchanged (page number is not stripped; backend canonicalizes by album `aid`).
- Deduplicate thumbnail candidates by album `aid` across base/slide/page variants.
- Add `test/wnacg-pages.test.mjs` (5 tests); suite total 62 tests passing.
- UserScript header version 1.1.2.

## 1.1.1 — prior release

- Initial public repository import of WHC 页面投递: current-page panel, WNACG thumbnail buttons, e-hentai compact-list row buttons and e-hentai Thumbnail (`dm_t`) gallery buttons.
