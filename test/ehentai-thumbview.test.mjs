// v1.1.1 supports the e-hentai 『Thumbnail』 display mode (dm_t) with NO script
// change: real Thumbnail cards are div.itg.gld > div.gl1t, each with a title
// anchor and a separate big img-inside-a thumbnail anchor to the same gallery.
// These tests pin that behaviour: 25 cards -> 25 buttons (2 anchors, one target
// each), buttons on the real img bottom-right, correct per-card POSTs, pending
// independence, scroll/dynamic handling. Node:vm harness + mock GM_*, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHarness, SCRIPT_SOURCE, TEST_ENDPOINT } from './harness.mjs';

const preset = () => ({ store: { 'whc.endpointUrl': TEST_ENDPOINT } });
const LIST = 'https://e-hentai.org/';
const OK202 = { status: 202, responseText: JSON.stringify({ ok: true, status: 'queued', runId: 'run-eh-thumb-1', message: 'queued' }) };

// Real g.css (thumbnail view): .gld display:flex/grid, .gl1t column 267px max,
// .gl3t>a>img, .gl4t title 32px. Thumbnail images have varied heights.
const HEIGHTS = [340, 141, 250, 184, 300, 132, 200, 220];

function addThumbCard(h, i, opts = {}) {
  const doc = h.doc;
  const gid = opts.gid || String(6600000 + i);
  const token = opts.token || 'aaaaaaaaaaaa';
  // 4 columns x 270px; realistic 430px tall rows, 340px images.
  const left = 30 + (i % 4) * 274;
  const top = opts.top !== undefined ? opts.top : 100 + Math.floor(i / 4) * 430;
  const width = 233;
  const height = opts.height !== undefined ? opts.height : HEIGHTS[i % HEIGHTS.length];
  const href = 'https://e-hentai.org/g/' + gid + '/' + token + (opts.suffix || '/');
  const card = doc.createElement('div'); card.className = 'gl1t';
  const titleA = doc.createElement('a'); titleA.href = href; titleA.className = 'gallery-title';
  titleA.rect = { left: left + 6, top: top + 4, width: 255, height: 32 };
  const title = doc.createElement('div'); title.className = 'gl4t glname glink';
  title.textContent = 'Fixture Gallery ' + i + ' 示例标题';
  title.rect = { left: left + 6, top: top + 4, width: 255, height: 32 };
  titleA.appendChild(title);
  const holder = doc.createElement('div'); holder.className = 'gl3t';
  holder.rect = { left: left + 15, top: top + 40, width: width + 2, height: height + 2 };
  const imgA = doc.createElement('a'); imgA.href = href; imgA.className = 'gallery-thumb';
  imgA.rect = { left: left + 16, top: top + 41, width: width, height: height };
  const img = doc.createElement('img');
  img.rect = { left: left + 16, top: top + 41, width: width, height: height };
  imgA.appendChild(img); holder.appendChild(imgA);
  card.appendChild(titleA); card.appendChild(holder);
  // Non-gallery link in the footer, as on the real page (torrent icon 15px):
  // must never receive a button.
  const extraA = doc.createElement('a');
  extraA.href = 'https://e-hentai.org/gallerytorrents.php?gid=' + gid + '&t=' + token;
  extraA.rect = { left: left + 180, top: top + height + 52, width: 15, height: 15 };
  const tiny = doc.createElement('img'); tiny.rect = { left: left + 180, top: top + height + 52, width: 15, height: 15 };
  extraA.appendChild(tiny); card.appendChild(extraA);
  const rectNodes = [title, titleA, holder, imgA, img, extraA, tiny];
  return { card, titleA, title, holder, imgA, img, extraA, tiny, href, gid, token, rectNodes };
}

function addThumbGrid(h, count = 25) {
  const grid = h.doc.createElement('div'); grid.className = 'itg gld';
  const cards = [];
  for (let i = 0; i < count; i++) { const c = addThumbCard(h, i); grid.appendChild(c.card); cards.push(c); }
  h.doc.body.appendChild(grid);
  h.notifyMutation(); h.flushRaf();
  return { grid, cards };
}

function shiftRects(nodes, dy) { for (const n of nodes) n.rect = { ...n.rect, top: n.rect.top + dy }; }
function isVisible(c, vp) {
  const r = c.img.rect;
  const left = Math.max(r.left, 0), top = Math.max(r.top, 0);
  const right = Math.min(r.left + r.width, vp.width), bottom = Math.min(r.top + r.height, vp.height);
  return right - left >= 36 && bottom - top >= 20;
}

test('e-h Thumbnail view (dm_t): 25 div.gl1t cards with img-in-a -> 25 buttons (not 50), one per gallery target', () => {
  const h = createHarness({ ...preset(), href: LIST }); h.setViewport(1280, 900);
  const { cards } = addThumbGrid(h, 25);
  assert.equal(h.thumbButtons().length, 25, '25 records, title anchors deduped into the same target');
  assert.equal(new Set(cards.map((c) => c.href)).size, 25, '25 distinct gallery hrefs');
  const visible = h.visibleThumbButtons();
  const wantVisible = cards.filter((c) => isVisible(c, { width: 1280, height: 900 })).length;
  assert.ok(wantVisible > 4 && wantVisible < 25, 'fixture must have both visible and below-the-fold cards');
  assert.equal(visible.length, wantVisible, 'buttons are visible exactly for cards intersecting the viewport');
  for (const b of h.thumbButtons()) assert.equal(b.textContent, '下载');
  // Every visible button is inside its own thumbnail image rect, at bottom-right.
  for (const b of visible) {
    const idx = h.thumbButtons().indexOf(b);
    const img = cards[idx].img.rect;
    const x = parseInt(b.style.left, 10), y = parseInt(b.style.top, 10);
    assert.equal(x, Math.round(img.left + img.width - 72 - 6));
    assert.equal(y, Math.round(img.top + img.height - 30 - 6));
    assert.ok(x >= img.left && x + 72 <= img.left + img.width);
    assert.ok(y >= img.top && y + 30 <= img.top + img.height);
    assert.ok(y >= cards[idx].titleA.rect.top + cards[idx].titleA.rect.height, 'not placed on the title anchor');
    assert.ok(x >= img.left && y >= img.top);
  }
  assert.equal(h.requestCount, 0, 'no request before a click');
});

test('e-h Thumbnail view: clicking each button POSTs exactly that thumbnail anchor href (form single url field, no nav)', () => {
  const h = createHarness({ ...preset(), href: LIST }); h.setViewport(1280, 900);
  const { cards } = addThumbGrid(h, 25);
  // Make all 25 cards visible in a tall viewport, then click every button.
  h.setViewport(1400, 4000); h.dispatchWindow('resize'); h.flushRaf();
  assert.equal(h.visibleThumbButtons().length, 25);
  for (let i = 0; i < 25; i++) {
    const b = h.thumbButtons()[i];
    assert.equal(b.hidden, false);
    b.click();
    const e = b.lastClickEvent;
    assert.equal(e.defaultPrevented, true, 'own button click prevented');
    assert.equal(e.propagationStopped, true);
    assert.equal(e.immediateStopped, true);
    assert.equal(h.requestCount, i + 1);
    const req = h.lastRequest.opts;
    assert.equal(req.method, 'POST'); assert.equal(req.url, TEST_ENDPOINT);
    assert.equal(req.headers['Content-Type'], 'application/x-www-form-urlencoded;charset=UTF-8');
    assert.deepEqual(Object.keys(req.headers), ['Content-Type']);
    assert.equal(req.timeout, 20000); assert.equal(req.anonymous, true);
    assert.deepEqual([...new URLSearchParams(req.data).keys()], ['url']);
    assert.equal(new URLSearchParams(req.data).get('url'), cards[i].href);
    assert.equal(req.data, 'url=' + encodeURIComponent(cards[i].href));
    h.respond(i, { status: 202, responseText: JSON.stringify({ ok: true, status: 'queued', runId: 'run-thumb-' + i }) });
    assert.equal(b.textContent, '已受理');
  }
  assert.equal(h.requestCount, 25);
  assert.ok(h.allVisibleText().includes('run-thumb-24'));
});

test('e-h Thumbnail view: per-card pending is independent; same card cannot double submit; others remain usable', () => {
  const h = createHarness({ ...preset(), href: LIST }); h.setViewport(1280, 900);
  addThumbGrid(h, 25);
  const [b0, b1] = h.thumbButtons();
  b0.click(); assert.equal(h.requestCount, 1);
  assert.equal(b0.textContent, '提交中…'); assert.equal(b0.getAttribute('aria-disabled'), 'true');
  assert.equal(b0.click(), true, 'aria-disabled button still receives click so its guard can prevent default');
  assert.equal(b0.lastClickEvent.defaultPrevented, true);
  assert.equal(h.requestCount, 1, 'no duplicate request while pending');
  assert.equal(b1.disabled, false); assert.equal(b1.textContent, '下载');
  b1.click(); assert.equal(h.requestCount, 2); assert.equal(b1.textContent, '提交中…');
  h.respond(0, OK202);
  assert.equal(b0.textContent, '已受理'); assert.equal(b0.getAttribute('aria-disabled'), 'true');
  assert.equal(b1.textContent, '提交中…'); assert.equal(b1.getAttribute('aria-disabled'), 'true');
  assert.ok(h.allVisibleText().includes('run-eh-thumb-1'));
  b0.click(); assert.equal(h.requestCount, 2, 'accepted card stays locked');
  h.respond(1, { status: 429, responseText: JSON.stringify({ ok: false, error: 'rate limited' }) });
  assert.equal(b1.textContent, '提交失败'); assert.equal(b1.getAttribute('aria-disabled'), 'true');
  assert.ok(h.statusText.includes('429'));
  b1.click(); assert.equal(h.requestCount, 2, 'failed card stays locked; no manual retry');
  h.thumbButtons()[2].click(); h.fire(2, 'timeout');
  assert.equal(h.thumbButtons()[2].textContent, '待确认');
  assert.equal(h.thumbButtons()[2].getAttribute('aria-disabled'), 'true');
  assert.ok(h.statusText.includes('结果未知'));
  assert.equal(h.requestCount, 3, 'timeout must not auto-retry');
});

test('e-h Thumbnail view: scroll repositions/reveals lower cards without new requests or duplicate records', () => {
  const h = createHarness({ ...preset(), href: LIST }); h.setViewport(1280, 900);
  const { cards } = addThumbGrid(h, 25);
  const beforeVisible = h.visibleThumbButtons().length;
  const beforeCount = h.thumbButtons().length;
  const beforeRects = cards.map((c) => JSON.stringify(c.img.rect));
  // Scroll down one viewport: all measurable rects move up by 800px (fake DOM).
  for (const c of cards) shiftRects(c.rectNodes, -800);
  h.dispatchWindow('scroll'); h.flushRaf();
  assert.equal(h.thumbButtons().length, beforeCount, 'no duplicate records after scroll');
  assert.equal(h.requestCount, 0, 'scrolling never submits');
  const afterVisible = h.visibleThumbButtons().length;
  assert.ok(afterVisible >= beforeVisible, 'scrolling reveals at least as many buttons');
  const all = h.thumbButtons();
  const vis = new Set(h.visibleThumbButtons());
  for (let i = 0; i < all.length; i++) {
    if (!vis.has(all[i])) continue;
    const img = cards[i].img.rect;
    // bottom-right of the image, clamped to the 1280x900 viewport when the
    // image bottom is below the fold (same formula as v1.1.0 WNACG buttons).
    const vl = Math.max(img.left, 0), vt = Math.max(img.top, 0);
    const vr = Math.min(img.left + img.width, 1280), vb = Math.min(img.top + img.height, 900);
    let wantLeft = Math.max(0, Math.min(vr - 72 - 6, 1280 - 72));
    let wantTop = Math.max(0, Math.min(vb - 30 - 6, 900 - 30));
    if (wantLeft < vl) wantLeft = Math.max(0, vl);
    if (wantTop < vt) wantTop = Math.max(0, vt);
    assert.equal(parseInt(all[i].style.left, 10), Math.round(wantLeft), 'card '+i);
    assert.equal(parseInt(all[i].style.top, 10), Math.round(wantTop), 'card '+i);
    if (img.left + img.width - 78 >= 0 && img.top + img.height - 36 >= 0) {
      assert.ok(parseInt(all[i].style.left, 10) <= img.left + img.width - 72);
      assert.ok(parseInt(all[i].style.top, 10) <= img.top + img.height - 30);
    }
  }
  // Scroll further off-screen: buttons hide, still no requests.
  for (const c of cards) shiftRects(c.rectNodes, -5000);
  h.dispatchWindow('scroll'); h.flushRaf();
  assert.equal(h.visibleThumbButtons().length, 0);
  assert.equal(h.thumbButtons().length, 25);
  assert.equal(h.requestCount, 0);
  assert.ok(beforeRects.length === 25);
});

test('e-h Thumbnail view: dynamic cards added/removed by MutationObserver get one button each and stale cards disappear', () => {
  const h = createHarness({ ...preset(), href: LIST }); h.setViewport(1280, 900);
  const { grid, cards } = addThumbGrid(h, 3);
  assert.equal(h.thumbButtons().length, 3);
  const extra = addThumbCard(h, 99, { gid: '6699999', top: 600 });
  grid.appendChild(extra.card); h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 4, 'new card gets exactly one button');
  // Add another copy of the same gallery: same target must not create a second button.
  const dup = addThumbCard(h, 100, { gid: '6699999', top: 700 }); grid.appendChild(dup.card);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 4, 'same targetKey stays one button');
  // Remove the extra + duplicate; both should disappear without sending.
  grid.removeChild(extra.card); grid.removeChild(dup.card); h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 3);
  const before = h.requestCount;
  h.thumbButtons()[0].click(); assert.equal(h.requestCount, before + 1);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), cards[0].href);
});

test('e-h Thumbnail view: non-gallery links / title-only cards / small icons get no button; visible cards only', () => {
  const h = createHarness({ ...preset(), href: LIST }); h.setViewport(1280, 900);
  // A card whose image link is NOT a gallery path (e.g. torrent page) must not get a button.
  const c = addThumbCard(h, 0, { top: 100, height: 300 });
  c.imgA.href = 'https://e-hentai.org/gallerytorrents.php?gid=6600000&t=aaaaaaaaaaaa';
  c.card.className = 'gl1t';
  const grid = h.doc.createElement('div'); grid.className = 'itg gld'; grid.appendChild(c.card); h.doc.body.appendChild(grid);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 0, 'non-gallery anchors must not get buttons');
  // Title-only card (no img anchor) — like a title anchor — gets no button either.
  const t = h.doc.createElement('div'); t.className = 'gl1t';
  const ta = h.doc.createElement('a'); ta.href = 'https://e-hentai.org/g/6600001/aaaaaaaaaaaa/';
  ta.rect = { left: 40, top: 500, width: 250, height: 32 };
  const td = h.doc.createElement('div'); td.className = 'gl4t glname glink'; td.rect = { left: 40, top: 500, width: 250, height: 32 };
  td.textContent = 'only title'; ta.appendChild(td); t.appendChild(ta); grid.appendChild(t);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 0, 'title-only anchor (no significant image/bg) gets no button');
});

test('e-h Thumbnail view static: real fixture has div.itg.gld + gl3t>a>img, no gltc, and script @version is unchanged', () => {
  const fx = fs.readFileSync(new URL('./fixtures/ehentai-thumbview.html', import.meta.url), 'utf8');
  assert.equal((fx.match(/<div class="gl1t">/g) || []).length, 25);
  assert.equal((fx.match(/class="gl3t"/g) || []).length, 25);
  assert.equal((fx.match(/<div class="itg gld">/g) || []).length, 1);
  assert.equal(fx.includes('<table'), false, 'not a compact table fixture (g.css still carries unused .gltc rules)');
  assert.equal(fx.includes('class="glthumb"'), false, 'no hover-preview .glthumb element in the Thumbnail view (only unused CSS rules remain in g.css)');
  assert.equal(fx.includes('@supports(display:grid)'), true, 'real thumbnail-view grid CSS kept');
  assert.equal(fx.includes('4411485'), false, 'real gid removed');
  assert.equal(fx.includes('<script'), false, 'no remote/script content');
  assert.ok(SCRIPT_SOURCE.includes('@version      1.3.0'), 'v1.3.0 still supports dm_t');
});
