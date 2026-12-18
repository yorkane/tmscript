// v1.3.0: localStorage submission ledger. Runs the REAL whc.user.js with the
// node:vm harness (mock DOM + mock GM_*), a shared FakeStorage for reloads/tabs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, FakeStorage, TEST_ENDPOINT, TEST_ENDPOINT_TOKEN } from './harness.mjs';

const KEY = 'whc.submissions.v1';
const preset = () => ({ store: { 'whc.endpointUrl': TEST_ENDPOINT } });
const ALBUM = 'https://www.wnacg.com/photos-index-aid-413137.html';
const LIST = 'https://www.wnacg.com/albums.html';
const OK202 = (runId = 'run-ledger-1') => ({ status: 202, responseText: JSON.stringify({ ok: true, status: 'queued', runId, message: 'queued' }) });
const ledgerOf = (h) => { const raw = h.storage.getItem(KEY); return raw ? JSON.parse(raw) : null; };

function afterMount(h) { h.notifyMutation(); h.flushRaf(); return h; }

function addImageAnchor(h, href, rect = { left: 20, top: 20, width: 180, height: 220 }) {
  const a = h.doc.createElement('a');
  a.href = href;
  const img = h.doc.createElement('img');
  img.rect = rect;
  a.appendChild(img);
  h.doc.body.appendChild(a);
  return a;
}

// ---------------------------------------------------------------------------
// 1. claim happens synchronously BEFORE GM_xmlhttpRequest
// ---------------------------------------------------------------------------
test('claim is written to localStorage synchronously before GM_xmlhttpRequest; 202 updates it to accepted', () => {
  const h = createHarness({ ...preset(), href: ALBUM, storage: new FakeStorage() });
  assert.equal(h.storage.getItem(KEY), null, 'init does not write anything');
  const orig = h.sandbox.GM_xmlhttpRequest;
  let atRequest = null;
  h.sandbox.GM_xmlhttpRequest = (opts) => { atRequest = h.storage.getItem(KEY); return orig(opts); };
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.ok(atRequest, 'ledger already persisted when the network call starts');
  const during = JSON.parse(atRequest);
  assert.equal(during.v, 1);
  assert.equal(during.records['wnacg:413137'].status, 'pending');
  assert.equal(typeof during.records['wnacg:413137'].at, 'number');
  assert.equal(h.dom.submit.textContent, '正在提交…');
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
  h.respond(0, OK202('run-ledger-XYZ'));
  const after = ledgerOf(h);
  assert.equal(after.records['wnacg:413137'].status, 'accepted');
  assert.equal(after.records['wnacg:413137'].runId, 'run-ledger-XYZ');
  assert.equal(after.records['wnacg:413137'].pending !== undefined, false);
  assert.match(h.statusText, /runId: run-ledger-XYZ/);
  assert.match(h.statusText, /已锁定/);
  // A second click (handler still installed, aria-disabled only) never POSTs again.
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
});

// ---------------------------------------------------------------------------
// 2. reload: accepted persists, main + old and newly scanned thumbnails are locked
// ---------------------------------------------------------------------------
test('accepted state survives reload: main panel, existing and dynamically added thumbnails stay locked; no request', () => {
  const storage = new FakeStorage();
  const h1 = createHarness({ ...preset(), href: ALBUM, storage });
  h1.dom.submit.click();
  h1.respond(0, OK202('run-reload-1'));
  assert.equal(ledgerOf(h1).records['wnacg:413137'].status, 'accepted');

  const h2 = createHarness({ ...preset(), href: ALBUM, storage }); // simulated page reload
  assert.equal(h2.requestCount, 0, 'restoring the ledger sends nothing');
  assert.equal(h2.dom.submit.textContent, '已受理（已锁定）');
  assert.equal(h2.dom.submit.getAttribute('aria-disabled'), 'true');
  assert.equal(h2.statusKind, 'success');
  assert.match(h2.statusText, /已提交并受理（已锁定/);
  assert.match(h2.statusText, /runId: run-reload-1/);
  h2.dom.submit.click();
  assert.equal(h2.requestCount, 0, 'no duplicate POST after reload');

  // A list page (different document URL, same origin) with a thumbnail for the same aid.
  const h3 = createHarness({ ...preset(), href: LIST, storage });
  const a = addImageAnchor(h3, 'https://www.wnacg.com/photos-index-aid-413137.html?from=list#x');
  afterMount(h3);
  assert.equal(h3.thumbButtons().length, 1);
  assert.equal(h3.thumbButtons()[0].textContent, '已受理');
  assert.equal(h3.thumbButtons()[0].getAttribute('data-state'), 'accepted');
  assert.equal(h3.thumbButtons()[0].getAttribute('aria-disabled'), 'true');
  h3.thumbButtons()[0].click();
  assert.equal(h3.requestCount, 0);
  assert.equal(h3.thumbButtons()[0].lastClickEvent.defaultPrevented, true, 'click is still prevented from navigating');
  assert.equal(h3.thumbButtons()[0].lastClickEvent.propagationStopped, true);
  // dynamic insertion after reload: same aid via another page variant adds no second button
  const b = addImageAnchor(h3, 'https://www.wnacg.com/photos-slide-page-2-aid-413137.html', { left: 300, top: 20, width: 180, height: 220 });
  afterMount(h3);
  assert.equal(h3.thumbButtons().length, 1, 'one button per canonical aid');
  assert.ok(b.href.includes('photos-slide-page-2-aid-413137'));
  // dynamic insertion for a different aid: a fresh clickable button, while the old one stays locked
  addImageAnchor(h3, 'https://www.wnacg.com/photos-index-aid-413138.html', { left: 500, top: 20, width: 180, height: 220 });
  afterMount(h3);
  assert.equal(h3.thumbButtons().length, 2);
  assert.equal(h3.thumbButtons()[0].getAttribute('data-state'), 'accepted');
  assert.equal(h3.thumbButtons()[1].getAttribute('data-state'), 'idle');
  h3.thumbButtons()[0].click();
  assert.equal(h3.requestCount, 0);
  h3.thumbButtons()[1].click();
  assert.equal(h3.requestCount, 1, 'a new aid is allowed exactly once');
});

// ---------------------------------------------------------------------------
// 3. WNACG aid aggregation: main page submit <-> thumbnail, page variants
// ---------------------------------------------------------------------------
test('WNACG main submit (page 5) locks same-aid thumbnails on other page variants; another aid stays usable', () => {
  const storage = new FakeStorage();
  const PAGE5 = 'https://www.wnacg.com/photos-index-page-5-aid-414198.html?from=pager#p5';
  const h = createHarness({ ...preset(), href: PAGE5, storage });
  addImageAnchor(h, 'https://www.wnacg.com/photos-index-aid-414198.html', { left: 20, top: 20, width: 180, height: 220 });
  addImageAnchor(h, 'https://wnacg.com/photos-slide-aid-414198.html', { left: 250, top: 20, width: 180, height: 220 });
  addImageAnchor(h, 'https://www.wnacg.com/photos-index-aid-414199.html', { left: 500, top: 20, width: 180, height: 220 });
  afterMount(h);
  assert.equal(h.thumbButtons().length, 2, 'the two 414198 anchors dedupe to one button; 414199 gets another');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), PAGE5, 'main posts the exact page5 href');
  assert.equal(h.thumbButtons()[0].getAttribute('data-state'), 'pending');
  assert.equal(h.thumbButtons()[1].getAttribute('data-state'), 'idle');
  h.respond(0, OK202('run-page5'));
  assert.equal(h.thumbButtons()[0].textContent, '已受理');
  assert.equal(h.thumbButtons()[1].textContent, '下载');
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1, 'same aid via another page variant must not re-submit');
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
});

test('WNACG thumbnail submit locks the main panel after navigation to the same album (and vice versa)', () => {
  const storage = new FakeStorage();
  const h = createHarness({ ...preset(), href: LIST, storage });
  addImageAnchor(h, 'https://www.wnacg.com/photos-index-aid-410000.html');
  addImageAnchor(h, 'https://www.wnacg.com/photos-index-aid-410001.html', { left: 250, top: 20, width: 180, height: 220 });
  afterMount(h);
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  h.respond(0, OK202('run-thumb-410000'));
  assert.equal(h.thumbButtons()[0].textContent, '已受理');
  // SPA / link navigation: the next click reads the new location.href
  h.location.href = 'https://www.wnacg.com/photos-index-aid-410000.html?fresh=1#top';
  h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'main panel on the same album is locked, not re-submitted');
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
  assert.match(h.statusText, /已锁定/);
  // A different album is still allowed. First click shows the unsupported warning? No: use its known album URL.
  h.location.href = 'https://www.wnacg.com/photos-slide-page-3-aid-410001.html';
  h.dom.submit.click();
  assert.equal(h.requestCount, 2, 'different aid may be submitted once');
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), 'https://www.wnacg.com/photos-slide-page-3-aid-410001.html');
});

// ---------------------------------------------------------------------------
// 4. e-hentai identity is gid-only across tokens and across entry points
// ---------------------------------------------------------------------------
test('e-hentai records aggregate by gid only: different hex token, query, list thumbnail and gallery main share the lock', () => {
  const storage = new FakeStorage();
  const h = createHarness({ ...preset(), href: 'https://e-hentai.org/', storage });
  addImageAnchor(h, 'https://e-hentai.org/g/4410253/aaaaaaaaaaaa/?nw=session');
  addImageAnchor(h, 'https://e-hentai.org/g/4410253/BBBBBBBBBBBB#other', { left: 250, top: 20, width: 180, height: 220 });
  addImageAnchor(h, 'https://e-hentai.org/g/4410254/cccccccccccc', { left: 500, top: 20, width: 180, height: 220 });
  afterMount(h);
  assert.equal(h.thumbButtons().length, 3);
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  assert.equal(ledgerOf(h).records['ehentai:4410253'].status, 'pending');
  h.respond(0, OK202('run-eh-4410253'));
  assert.equal(ledgerOf(h).records['ehentai:4410253'].status, 'accepted');
  assert.equal(h.thumbButtons()[0].textContent, '已受理');
  assert.equal(h.thumbButtons()[1].textContent, '已受理', 'same gid with another hex token shares the ledger identity');
  assert.equal(h.thumbButtons()[2].textContent, '下载', 'other gid is independent');
  h.thumbButtons()[1].click();
  assert.equal(h.requestCount, 1, 'the other-token anchor for the same gid is locked');
  // main panel on the gallery page (different token again) is locked by gid
  h.location.href = 'https://e-hentai.org/g/4410253/dddddddddddd/?nw=session#p2';
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
  // reload on the thumbnail view page with yet another token still knows the gid
  const h2 = createHarness({ ...preset(), href: 'https://e-hentai.org/?inline_set=dm_t', storage });
  addImageAnchor(h2, 'https://e-hentai.org/g/0004410253/eeeeeeeeeeee');
  afterMount(h2);
  assert.equal(h2.thumbButtons().length, 1);
  assert.equal(h2.thumbButtons()[0].textContent, '已受理');
  h2.thumbButtons()[0].click();
  assert.equal(h2.requestCount, 0);
  // ledger must not contain any gallery path token or URL
  const raw = storage.getItem('whc.submissions.v1');
  for (const t of ['aaaaaaaaaaaa', 'BBBBBBBBBBBB', 'cccccccccccc', 'dddddddddddd', 'eeeeeeeeeeee', 'https://']) {
    assert.equal(raw.includes(t), false, 'ledger must not contain: ' + t);
  }
});


// ---------------------------------------------------------------------------
// 5. every sent request stays locked for all outcomes, and after reload
// ---------------------------------------------------------------------------
test('HTTP 400/401/429/500/503 -> failed, locked, persisted; reload stays locked with no retry', () => {
  for (const [status, body] of [
    [400, { ok: false, error: 'invalid_url', message: 'bad url detail' }],
    [401, { ok: false, error: 'unauthorized' }],
    [429, { ok: false, error: 'rate_limited', message: 'slow down' }],
    [500, { ok: false, error: 'internal_error', message: 'boom' }],
    [503, { ok: false, error: 'whc_disabled', message: 'disabled' }]
  ]) {
    const storage = new FakeStorage();
    const h = createHarness({ ...preset(), href: ALBUM, storage });
    h.dom.submit.click();
    h.respond(0, { status, responseText: JSON.stringify(body) });
    const rec = ledgerOf(h).records['wnacg:413137'];
    assert.equal(rec.status, 'failed', 'status ' + status);
    assert.equal(rec.code, 'http_' + status);
    assert.equal(h.dom.submit.textContent, '提交失败（已锁定）');
    assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
    assert.equal(storage.getItem(KEY).includes('bad url detail'), false, 'server message text is not persisted');
    h.dom.submit.click();
    assert.equal(h.requestCount, 1, 'failed submission is not retried: ' + status);
    const h2 = createHarness({ ...preset(), href: ALBUM, storage });
    assert.equal(h2.dom.submit.textContent, '提交失败（已锁定）');
    h2.dom.submit.click();
    assert.equal(h2.requestCount, 0, 'failed state survives reload: ' + status);
    h2.dom.submit.click();
    assert.equal(h2.requestCount, 0);
  }
});

test('timeout / onerror / onabort / non-JSON 2xx / undefined status -> unknown, locked, persisted; reload stays locked', () => {
  for (const how of ['timeout', 'error', 'abort', 'nonjson', 'noresponse']) {
    const storage = new FakeStorage();
    const h = createHarness({ ...preset(), href: ALBUM, storage });
    h.dom.submit.click();
    if (how === 'timeout' || how === 'error' || how === 'abort') h.fire(0, how);
    if (how === 'nonjson') h.respond(0, { status: 202, responseText: '<html>not json</html>' });
    if (how === 'noresponse') h.respond(0, { status: 0, responseText: '' });
    const rec = ledgerOf(h).records['wnacg:413137'];
    assert.equal(rec.status, 'unknown', how);
    assert.equal(h.statusKind, 'warning', how);
    assert.equal(h.dom.submit.textContent, '结果未知（已锁定）', how);
    assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true', how);
    h.dom.submit.click();
    assert.equal(h.requestCount, 1, how + ': unknown result must not be retried');
    const h2 = createHarness({ ...preset(), href: ALBUM, storage });
    assert.equal(h2.dom.submit.textContent, '结果未知（已锁定）', how);
    h2.dom.submit.click();
    assert.equal(h2.requestCount, 0, how + ': unknown state survives reload');
  }
});

// ---------------------------------------------------------------------------
// 6. pending left behind by a reload/crash: locked, never auto-posted or unlocked
// ---------------------------------------------------------------------------
test('stale pending record after reload is shown as 等待确认（已锁定）, no prompt, no request, ledger untouched', () => {
  const storage = new FakeStorage();
  const h1 = createHarness({ ...preset(), href: ALBUM, storage });
  addImageAnchor(h1, ALBUM);
  afterMount(h1);
  h1.dom.submit.click(); // never answered
  assert.equal(h1.requestCount, 1);
  assert.equal(ledgerOf(h1).records['wnacg:413137'].status, 'pending');

  const h2 = createHarness({ ...preset(), href: ALBUM, storage });
  assert.equal(h2.requestCount, 0, 'reload does not auto-submit');
  assert.equal(h2.dom.submit.textContent, '等待确认（已锁定）');
  assert.equal(h2.dom.submit.getAttribute('aria-disabled'), 'true');
  assert.match(h2.statusText, /等待确认/);
  assert.match(h2.statusText, /已锁定/);
  assert.match(h2.statusText, /请勿重复提交/);
  h2.dom.submit.click();
  assert.equal(h2.requestCount, 0, 'stale pending stays locked (no duplicate POST)');
  assert.equal(ledgerOf(h2).records['wnacg:413137'].status, 'pending', 'ledger is not overwritten by the blocked click');
  addImageAnchor(h2, ALBUM);
  afterMount(h2);
  assert.equal(h2.thumbButtons()[0].textContent, '等待确认');
  assert.equal(h2.thumbButtons()[0].getAttribute('data-state'), 'stale');
  h2.thumbButtons()[0].click();
  assert.equal(h2.requestCount, 0);
});

test('rapid double click synchronously claims once; two different targets may be in flight together', () => {
  const storage = new FakeStorage();
  const h = createHarness({ ...preset(), href: LIST, storage });
  addImageAnchor(h, 'https://www.wnacg.com/photos-index-aid-510001.html');
  addImageAnchor(h, 'https://www.wnacg.com/photos-index-aid-510002.html', { left: 250, top: 20, width: 180, height: 220 });
  afterMount(h);
  const [b0, b1] = h.thumbButtons();
  b0.click(); b0.click(); b0.click();
  assert.equal(h.requestCount, 1);
  b1.click();
  assert.equal(h.requestCount, 2);
  assert.equal(ledgerOf(h).records['wnacg:510001'].status, 'pending');
  assert.equal(ledgerOf(h).records['wnacg:510002'].status, 'pending');
  // the main panel double-click on an album page
  const m = createHarness({ ...preset(), href: ALBUM, storage: new FakeStorage() });
  m.dom.submit.click(); m.dom.submit.click();
  assert.equal(m.requestCount, 1);
});

// ---------------------------------------------------------------------------
// 7. nothing is claimed when no request was sent
// ---------------------------------------------------------------------------
test('unconfigured prompt cancel, invalid endpoint and unsupported-page warning do not write a claim', () => {
  let h = createHarness({ href: ALBUM, storage: new FakeStorage() });
  h.dom.submit.click(); // prompt dismissed (empty queue -> null)
  assert.equal(h.requestCount, 0);
  assert.equal(h.storage.map.size, 0, 'prompt cancel: no ledger entry');
  h.dom.submit.click();
  assert.equal(h.storage.map.size, 0);

  h = createHarness({ href: ALBUM, prompts: ['https://evil.example/whc/x'], storage: new FakeStorage() });
  h.dom.submit.click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.storage.map.size, 0, 'invalid endpoint: no ledger entry');

  h = createHarness({ ...preset(), href: 'https://www.wnacg.com/', storage: new FakeStorage() });
  h.dom.submit.click(); // unsupported: shows override, no request
  assert.equal(h.requestCount, 0);
  assert.equal(h.storage.map.size, 0, 'unsupported-page warning is not a claim');
  assert.match(h.statusText, /当前页面暂不支持直接投递/);
  assert.equal(h.dom.override.hidden, false);
  h.dom.override.click();
  assert.equal(h.requestCount, 1, 'explicit override still submits once and then claims');
  assert.equal(Object.keys(ledgerOf(h).records).length, 1);
  assert.match(Object.keys(ledgerOf(h).records)[0], /^url:[0-9a-f]{16}$/, 'override target is a one-way hash, not the URL');
  h.dom.override.click();
  assert.equal(h.requestCount, 1, 'override is locked after sending too');
});

test('invalid saved endpoint creates no claim; main click on restored locked page never prompts for configuration', () => {
  const storage = new FakeStorage();
  const h = createHarness({ href: ALBUM, storage, store: { 'whc.endpointUrl': 'https://evil.example/whc/x' } });
  h.dom.submit.click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.storage.map.size, 0);
  // Now a stored accepted record with NO endpoint configured: still locked, no prompt.
  storage.setItem(KEY, JSON.stringify({ v: 1, records: { 'wnacg:413137': { status: 'accepted', at: 1, updatedAt: 2, runId: 'r-old' } } }));
  const h2 = createHarness({ href: ALBUM, storage });
  assert.equal(h2.dom.submit.textContent, '已受理（已锁定）');
  h2.dom.submit.click();
  assert.equal(h2.stats.prompts, 0);
  assert.equal(h2.requestCount, 0);
});

// ---------------------------------------------------------------------------
// 8. corrupted storage and storage exceptions are handled safely (fail closed)
// ---------------------------------------------------------------------------
test('corrupt JSON / wrong schema / invalid record are treated as empty and replaced safely', () => {
  let h = createHarness({ ...preset(), href: ALBUM, storageInitial: { [KEY]: '{not valid json' } });
  assert.equal(h.dom.submit.textContent, '投递到 WHC');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(ledgerOf(h).records['wnacg:413137'].status, 'pending');
  h.respond(0, OK202('run-repaired'));
  assert.equal(ledgerOf(h).records['wnacg:413137'].status, 'accepted');

  h = createHarness({ ...preset(), href: ALBUM, storageInitial: { [KEY]: JSON.stringify({ v: 999, records: { 'wnacg:413137': { status: 'accepted', at: 1 } } }) } });
  assert.equal(h.dom.submit.textContent, '投递到 WHC', 'unknown schema version ignored');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);

  h = createHarness({ ...preset(), href: ALBUM, storageInitial: { [KEY]: JSON.stringify({ v: 1, records: { 'wnacg:413137': { status: 'whatever', at: 1 } } }) } });
  assert.equal(h.dom.submit.textContent, '投递到 WHC', 'invalid status ignored');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
});

test('localStorage throws: fail-closed in-memory claim, warning text, no duplicate POST; recovers when storage works', () => {
  const storage = new FakeStorage();
  storage.failReads = true;
  storage.failWrites = true;
  const h = createHarness({ ...preset(), href: ALBUM, storage });
  assert.equal(h.dom.submit.textContent, '投递到 WHC');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'storage unavailable still allows the one explicit attempt');
  assert.equal(h.dom.submit.textContent, '正在提交…');
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'in-memory claim blocks immediate repeat');
  h.respond(0, OK202('run-failclosed'));
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
  assert.match(h.statusText, /无法写入本地记录/, 'user is warned that storage failed');
  assert.match(h.statusText, /内存中锁定/);
  h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'still locked by in-memory record after storage exception');
  h.dom.submit.disabled = false;
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  // storage becomes available again, but the write never landed: memory must still win
  storage.failReads = false; storage.failWrites = false;
  h.dispatchStorage();
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
});

test('write-only failure (quota) keeps the memory claim across later reads and warns', () => {
  const storage = new FakeStorage();
  storage.failWrites = true;
  const h = createHarness({ ...preset(), href: ALBUM, storage });
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(storage.map.size, 0, 'nothing could be written');
  h.respond(0, OK202('run-quota'));
  assert.match(h.statusText, /无法写入本地记录/);
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  // a later storage event reads valid (stale) storage without our record: memory still locks
  h.dispatchStorage();
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  // storage works again: the in-memory outcome is persisted on the next write of another target
  storage.failWrites = false;
  h.location.href = 'https://www.wnacg.com/photos-index-aid-413138.html';
  h.dom.submit.click();
  assert.equal(h.requestCount, 2);
  const saved = ledgerOf(h).records;
  assert.equal(saved['wnacg:413137'].status, 'accepted', 'previously memory-only record is merged on write');
  assert.equal(saved['wnacg:413138'].status, 'pending');
});

// ---------------------------------------------------------------------------
// 9. cross-tab storage events
// ---------------------------------------------------------------------------
test('storage event from another tab updates the UI and blocks a click; unrelated keys are ignored; clear unlocks', () => {
  const storage = new FakeStorage();
  const h1 = createHarness({ ...preset(), href: 'https://www.wnacg.com/photos-index-aid-510001.html', storage });
  const h2 = createHarness({ ...preset(), href: LIST, storage });
  addImageAnchor(h2, 'https://www.wnacg.com/photos-index-aid-510001.html');
  afterMount(h2);
  assert.equal(h2.thumbButtons()[0].textContent, '下载');
  h1.dom.submit.click();
  assert.equal(h1.requestCount, 1);
  h2.dispatchStorage(); // event for the ledger key
  assert.equal(h2.thumbButtons()[0].textContent, '等待确认', 'other tab sees pending as locked waiting state');
  assert.equal(h2.thumbButtons()[0].getAttribute('aria-disabled'), 'true');
  h2.thumbButtons()[0].click();
  assert.equal(h2.requestCount, 0, 'claim from another tab blocks a click even without a native disabled button');
  h1.respond(0, OK202('run-cross-tab'));
  h2.dispatchStorage();
  assert.equal(h2.thumbButtons()[0].textContent, '已受理');
  assert.equal(h2.thumbButtons()[0].getAttribute('data-state'), 'accepted');
  // h2's own main panel (albums list page, a separate identity) stays idle
  assert.equal(h2.dom.submit.textContent, '投递到 WHC');
  // unrelated localStorage keys must not touch our UI
  h2.dispatchStorage('some.other.key');
  assert.equal(h2.thumbButtons()[0].textContent, '已受理');
  // Clearing site data unlocks: documented limitation, explicit manual reset.
  storage.clear();
  h2.dispatchStorage(null);
  assert.equal(h2.thumbButtons()[0].textContent, '下载');
  assert.equal(h2.thumbButtons()[0].getAttribute('aria-disabled'), null);
  h2.thumbButtons()[0].click();
  assert.equal(h2.requestCount, 1, 'after clearing site data the target can be submitted again');
});

test('storage event can also lock the main panel (accepted / stale from another tab)', () => {
  const storage = new FakeStorage();
  const h1 = createHarness({ ...preset(), href: ALBUM, storage });
  const h2 = createHarness({ ...preset(), href: ALBUM, storage });
  assert.equal(h2.dom.submit.textContent, '投递到 WHC');
  h1.dom.submit.click();
  h2.dispatchStorage();
  assert.equal(h2.dom.submit.textContent, '等待确认（已锁定）');
  h2.dom.submit.click();
  assert.equal(h2.requestCount, 0);
  h1.respond(0, OK202('run-main-cross'));
  h2.dispatchStorage();
  assert.equal(h2.dom.submit.textContent, '已受理（已锁定）');
  assert.match(h2.statusText, /runId: run-main-cross/);
  h2.dom.submit.click();
  assert.equal(h2.requestCount, 0);
});

// ---------------------------------------------------------------------------
// 10. ledger content: minimal, no secrets / URLs / tokens
// ---------------------------------------------------------------------------
test('ledger stores only identifiers, state, timestamps, runId and error code: no endpoint, tokens, URLs or headers', () => {
  const storage = new FakeStorage();
  const h = createHarness({ ...preset(), href: 'https://e-hentai.org/g/4410253/abcdef0123456789/', storage });
  h.dom.submit.click();
  h.respond(0, OK202('run-minimal'));
  const raw = storage.getItem(KEY);
  const parsed = JSON.parse(raw);
  assert.deepEqual(Object.keys(parsed.records), ['ehentai:4410253']);
  assert.deepEqual(Object.keys(parsed.records['ehentai:4410253']).sort(), ['at', 'runId', 'status', 'updatedAt']);
  for (const secret of [TEST_ENDPOINT, TEST_ENDPOINT_TOKEN, 'abcdef0123456789', 'https://', 'e-hentai.org/g/', 'Content-Type', 'Authorization', 'url=']) {
    assert.equal(raw.includes(secret), false, 'ledger must not contain ' + secret);
  }
  // error responses persist only the short status code, never the server message
  const h2 = createHarness({ ...preset(), href: ALBUM, storage });
  h2.dom.submit.click();
  h2.respond(0, { status: 400, responseText: JSON.stringify({ ok: false, error: 'invalid_url', message: 'server secret text' }) });
  const raw2 = storage.getItem(KEY);
  assert.equal(raw2.includes('server secret text'), false);
  assert.equal(JSON.parse(raw2).records['wnacg:413137'].code, 'http_400');
  assert.equal(raw2.includes(TEST_ENDPOINT_TOKEN), false);
  // pending claims have no runId yet and stay minimal
  const h3 = createHarness({ ...preset(), href: LIST, storage });
  addImageAnchor(h3, 'https://www.wnacg.com/photos-index-aid-510002.html');
  afterMount(h3);
  h3.thumbButtons()[0].click();
  const pendingRec = ledgerOf(h3).records['wnacg:510002'];
  assert.deepEqual(Object.keys(pendingRec).sort(), ['at', 'status', 'updatedAt']);
});
