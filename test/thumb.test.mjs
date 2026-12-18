// Tests for the v1.1.0 per-thumbnail 'download' buttons. Runs the REAL
// whc.user.js inside the node:vm harness with a mock DOM and mock GM_* API.
// No network, no real token, no browser profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, SCRIPT_SOURCE, TEST_ENDPOINT, TEST_ENDPOINT_TOKEN } from './harness.mjs';

const preset = () => ({ store: { 'whc.endpointUrl': TEST_ENDPOINT } });
const PAGE = 'https://www.wnacg.com/albums.html';
const OK202 = (runId = 'run-thumb-1') => ({
  status: 202,
  responseText: JSON.stringify({ ok: true, status: 'queued', runId, message: 'queued' })
});

function addAnchor(doc, href, rect) {
  const a = doc.createElement('a');
  a.href = href;
  if (rect) a.rect = rect;
  return a;
}

function addImg(doc, rect, attrs = {}) {
  const im = doc.createElement('img');
  im.rect = rect;
  for (const [k, v] of Object.entries(attrs)) im.setAttribute(k, v);
  return im;
}

function background(el, value) {
  el.computedStyle.backgroundImage = value;
  return el;
}

function pseudo(el, name, value, extra = {}) {
  el.pseudoStyles[name] = {
    display: 'inline', visibility: 'visible', opacity: '1', backgroundImage: value, ...extra
  };
  return el;
}

// Mirrors the real WNACG listing DOM observed on 2026-12-17: each item is
// li.gallary_item > div.pic_box > a[href][title] > img + div.info .title a.
// The title anchor is a text-only link to the SAME gallery.
function addWnacgListing(h, count = 20) {
  const doc = h.doc;
  const ul = doc.createElement('ul');
  const anchors = [];
  const titles = [];
  for (let i = 0; i < count; i++) {
    const li = doc.createElement('li');
    li.className = 'gallary_item';
    const anchor = addAnchor(doc,
      'https://www.wnacg.com/photos-index-aid-' + (410000 + i) + '.html?from=list&i=' + i + '#item-' + i,
      { left: 12 + (i % 5) * 180, top: 10 + Math.floor(i / 5) * 260, width: 160, height: 224 });
    anchor.className = 'pic';
    anchor.setAttribute('title', 'gallery ' + i);
    const image = addImg(doc, { left: 13 + (i % 5) * 180, top: 11 + Math.floor(i / 5) * 260, width: 158, height: 222 }, {
      src: 'https://example.invalid/thumb-' + i + '.jpg', alt: 'gallery ' + i
    });
    anchor.appendChild(image);
    li.appendChild(anchor);
    const title = addAnchor(doc, anchor.href, { left: 12 + (i % 5) * 180, top: 240 + Math.floor(i / 5) * 260, width: 160, height: 28 });
    title.className = 'title';
    title.textContent = '文字标题 ' + i;
    li.appendChild(title);
    ul.appendChild(li);
    anchors.push(anchor); titles.push(title);
  }
  doc.body.appendChild(ul);
  return { ul, anchors, titles };
}

function afterMount(h) {
  h.notifyMutation();
  h.flushRaf();
  return h;
}

test('real WNACG listing structure: 20 image anchors get one button each, 20 text titles get none', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  const { anchors, titles } = addWnacgListing(h, 20);
  afterMount(h);
  assert.equal(h.requestCount, 0, 'scanning never sends');
  // The observable button set is exactly the image anchors, not the 40 links.
  // All 20 candidates get records even those below the fold (viewport is 1120x760).
  assert.equal(h.thumbButtons().length, 20);
  assert.equal(h.visibleThumbButtons().length, 15, '5 columns x 3 rows intersect the initial viewport');
  assert.equal(h.thumbButtons().filter((b) => b.hidden).length, 5, 'offscreen buttons stay in the DOM but hidden');
  assert.equal(titles.filter((t) => h.thumbButtons().some((b) => b.parentNode === t)).length, 0);
  // Scrolling reveals the bottom-row records without needing any DOM mutation.
  for (const a of anchors) { a.rect.top -= 200; a.children[0].rect.top -= 200; }
  h.dispatchWindow('scroll'); h.flushRaf();
  assert.equal(h.visibleThumbButtons().length, 20, 'scroll makes previously offscreen records visible');
  for (const a of anchors) { a.rect.top += 200; a.children[0].rect.top += 200; }
  h.dispatchWindow('scroll'); h.flushRaf();
  assert.equal(h.visibleThumbButtons().length, 15);
  // Buttons live in our own closed-shadow overlay, not inside the site anchor.
  assert.equal(h.thumbHost().shadowMode, 'closed');
  assert.equal(h.thumbHost().shadowRoot, null);
  for (const b of h.thumbButtons()) {
    assert.equal(b.parentNode, h.thumbShadow().descendants().find((n) => n.className === 'thumb-layer'));
    assert.equal(b.getAttribute('type'), 'button');
    assert.equal(b.textContent, '下载');
    assert.equal(b.getAttribute('data-state'), 'idle');
    assert.equal(b.disabled, false);
    assert.match(b.getAttribute('aria-label'), /下载.*WHC/);
  }
  const firstHref = anchors[0].href;
  assert.equal(firstHref.includes('&'), true);
  const ae = anchors[0].listeners.get('click') || [];
  assert.equal(ae.length, 0, 'no click listener is attached to the site anchor');
  const button = h.thumbButtons()[0];
  button.click();
  assert.equal(h.requestCount, 1);
  assert.equal(button.lastClickEvent.defaultPrevented, true);
  assert.equal(button.lastClickEvent.propagationStopped, true);
  assert.equal(button.lastClickEvent.immediateStopped, true);
  const o = h.lastRequest.opts;
  assert.equal(o.method, 'POST');
  assert.equal(o.url, TEST_ENDPOINT);
  assert.deepEqual({ ...o.headers }, { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' });
  assert.equal(o.timeout, 20000);
  assert.equal(o.anonymous, true);
  assert.equal(o.data, 'url=' + encodeURIComponent(firstHref), 'the thumbnail href is posted UNCHANGED (query/fragment kept)');
  assert.deepEqual([...new URLSearchParams(o.data).keys()], ['url']);
  assert.equal(/\b(title|token|Authorization|cookie)\b/i.test(o.data), false);
  assert.equal(button.getAttribute('aria-disabled'), 'true', 'aria-disabled, not native disabled (guard must run)');
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, '提交中…');
  assert.equal(button.getAttribute('data-state'), 'pending');
  assert.match(h.statusText, /正在提交所选链接到 WHC/);
  h.respond(0, OK202('run-thumb-XYZ'));
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute('aria-disabled'), 'true');
  assert.equal(button.textContent, '已受理');
  assert.equal(button.getAttribute('data-state'), 'accepted');
  assert.match(h.statusText, /runId: run-thumb-XYZ/);
  assert.match(h.statusText, /已受理不代表下载成功/);
  assert.equal(h.thumbButtons()[1].textContent, '下载', 'other thumbnails keep their own state');
  // A settled submit is permanently locked: another click (and even a forced re-enable)
  // must not POST again.
  button.click();
  assert.equal(h.requestCount, 1);
  button.disabled = false; button.click();
  assert.equal(h.requestCount, 1);
  assert.equal(button.getAttribute('data-state'), 'accepted');
  const saved = JSON.parse(h.storage.getItem('whc.submissions.v1')).records;
  assert.equal(Object.keys(saved).length, 1);
  assert.equal(saved[Object.keys(saved)[0]].status, 'accepted');
});

test('same gallery via image anchor + textual title anchor (and query/hash/index variants) collapses to one button', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  const doc = h.doc;
  const small = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-70001.html?x=1', { left: 10, top: 10, width: 70, height: 70 });
  small.appendChild(addImg(doc, { left: 10, top: 10, width: 70, height: 70 }));
  doc.body.appendChild(small);
  const big = addAnchor(doc, 'https://wnacg.com/download-index-aid-00070001.html/?keep=1#frag', { left: 100, top: 10, width: 180, height: 240 });
  big.appendChild(addImg(doc, { left: 100, top: 10, width: 180, height: 240 }));
  doc.body.appendChild(big);
  const text = addAnchor(doc, 'https://www.wnacg.com/photos-slide-aid-70001.html#title', { left: 300, top: 10, width: 180, height: 30 });
  text.textContent = 'same gallery title';
  doc.body.appendChild(text);
  afterMount(h);
  assert.equal(h.thumbButtons().length, 1, 'one button per canonical target');
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), big.href,
    'the largest visual anchor wins and its href is submitted verbatim');

  const e = createHarness({ ...preset(), href: PAGE });
  const ea = addAnchor(e.doc, 'https://e-hentai.org/g/55123/ABCDEF0123/?x=1', { left: 5, top: 5, width: 120, height: 150 });
  ea.appendChild(addImg(e.doc, { left: 5, top: 5, width: 120, height: 150 }));
  e.doc.body.appendChild(ea);
  const eb = addAnchor(e.doc, 'https://e-hentai.org/g/55123/abcdef0123#other', { left: 5, top: 200, width: 120, height: 150 });
  eb.appendChild(addImg(e.doc, { left: 5, top: 200, width: 120, height: 150 }));
  e.doc.body.appendChild(eb);
  afterMount(e);
  assert.equal(e.thumbButtons().length, 1);
  e.thumbButtons()[0].click();
  assert.equal(e.requestCount, 1);
});

test('literal background-image on anchor, descendant, ::before or ::after gets a button (no <img> required)', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  const doc = h.doc;
  const direct = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-81001.html', { left: 10, top: 10, width: 160, height: 220 });
  background(direct, 'url("https://example.invalid/a.jpg")');
  doc.body.appendChild(direct);
  const child = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-81002.html', { left: 200, top: 10, width: 0, height: 0 });
  const layer = doc.createElement('div');
  layer.rect = { left: 200, top: 10, width: 150, height: 200 };
  background(layer, 'url(https://example.invalid/b.jpg)');
  child.appendChild(layer);
  doc.body.appendChild(child);
  const before = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-81003.html', { left: 400, top: 10, width: 150, height: 200 });
  pseudo(before, '::before', 'url(https://example.invalid/c.jpg)');
  doc.body.appendChild(before);
  const after = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-81004.html', { left: 600, top: 10, width: 140, height: 190 });
  pseudo(after, '::after', 'url(https://example.invalid/d.jpg)');
  doc.body.appendChild(after);
  afterMount(h);
  assert.equal(h.thumbButtons().length, 4);
  assert.equal(h.visibleThumbButtons().length, 4);
  h.thumbButtons()[0].click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), direct.href);
  h.thumbButtons()[1].click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), child.href);
});

test('lazy data-bg / data-background-image and unloaded lazy <img> are accepted without loading', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  const doc = h.doc;
  const a1 = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-82001.html', { left: 10, top: 10, width: 160, height: 200 });
  const d1 = doc.createElement('div');
  d1.rect = { left: 10, top: 10, width: 160, height: 200 };
  d1.setAttribute('data-bg', 'https://example.invalid/lazy1.jpg');
  a1.appendChild(d1); doc.body.appendChild(a1);
  const a2 = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-82002.html', { left: 210, top: 10, width: 160, height: 210 });
  a2.setAttribute('data-background-image', 'https://example.invalid/lazy2.jpg');
  doc.body.appendChild(a2);
  const a3 = addAnchor(doc, 'https://e-hentai.org/g/55124/abcdef1234/', { left: 410, top: 10, width: 200, height: 240 });
  const lazyImg = addImg(doc, { left: 410, top: 10, width: 200, height: 240 }, {
    src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
    'data-src': 'https://example.invalid/lazy3.webp',
    srcset: 'https://example.invalid/lazy3.webp 1x'
  });
  a3.appendChild(lazyImg); doc.body.appendChild(a3);
  afterMount(h);
  assert.equal(h.thumbButtons().length, 3);
  assert.equal(h.requestCount, 0);
  assert.doesNotMatch(SCRIPT_SOURCE, /new\s+Image\b|\.naturalWidth|\.naturalHeight|\.complete\b|\.decode\(/,
    'must not check image load state or create image probes');
});

test('non-image layers and non-gallery links are ignored: gradients, tiny sprites, site li backgrounds, logos, titles', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  const doc = h.doc;
  // A generic large list background is an ancestor, never a layer of the anchor.
  const li = doc.createElement('li');
  li.rect = { left: 5, top: 5, width: 300, height: 250 };
  background(li, 'url(https://example.invalid/hr.png)');
  const titleOnly = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-83001.html', { left: 5, top: 5, width: 300, height: 30 });
  titleOnly.textContent = 'only text';
  li.appendChild(titleOnly); doc.body.appendChild(li);
  // Gradient only: no url().
  const grad = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-83002.html', { left: 320, top: 5, width: 150, height: 180 });
  background(grad, 'linear-gradient(45deg, #fff, #000)'); doc.body.appendChild(grad);
  // Tiny background sprite on the anchor itself.
  const sprite = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-83003.html', { left: 500, top: 5, width: 20, height: 20 });
  background(sprite, 'url(https://example.invalid/sprite.png)'); doc.body.appendChild(sprite);
  // Large logo image pointing to a gallery-shaped URL but too small to be content.
  const logo = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-83004.html', { left: 540, top: 5, width: 30, height: 30 });
  logo.appendChild(addImg(doc, { left: 540, top: 5, width: 30, height: 30 })); doc.body.appendChild(logo);
  // Large content image, but the href is not an accepted gallery URL.
  const nav = addAnchor(doc, 'https://www.wnacg.com/albums.html', { left: 20, top: 300, width: 160, height: 200 });
  nav.appendChild(addImg(doc, { left: 20, top: 300, width: 160, height: 200 })); doc.body.appendChild(nav);
  const nav2 = addAnchor(doc, 'https://www.wnacg.com/search/?q=x', { left: 200, top: 300, width: 160, height: 200 });
  nav2.appendChild(addImg(doc, { left: 200, top: 300, width: 160, height: 200 })); doc.body.appendChild(nav2);
  // e-hentai compact layout: gallery title anchor contains text only; its thumbnail img is outside it (in td.gl2c).
  const ehRow = doc.createElement('tr');
  const gl2 = doc.createElement('td');
  const glthumb = doc.createElement('div');
  glthumb.appendChild(addImg(doc, { left: 400, top: 300, width: 180, height: 220 }));
  gl2.appendChild(glthumb); ehRow.appendChild(gl2);
  const ehName = doc.createElement('td');
  const ehTitle = addAnchor(doc, 'https://e-hentai.org/g/99001/abcdef1234/', { left: 600, top: 300, width: 200, height: 40 });
  const glink = doc.createElement('div'); glink.textContent = 'text-only title';
  ehTitle.appendChild(glink); ehName.appendChild(ehTitle); ehRow.appendChild(ehName);
  doc.body.appendChild(ehRow);
  afterMount(h);
  assert.equal(h.thumbButtons().length, 0);
  assert.equal(h.requestCount, 0);
});

test('hidden, opacity-0, display:none or fully offscreen anchors/layers get no visible button; scroll/resize says offscreen', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  const doc = h.doc;
  const mk = (id, mutate) => {
    const a = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-' + id + '.html', { left: 10, top: 10, width: 160, height: 200 });
    const img = addImg(doc, { left: 10, top: 10, width: 160, height: 200 });
    a.appendChild(img); doc.body.appendChild(a); mutate(a, img); return a;
  };
  mk(84001, (a) => { a.computedStyle.display = 'none'; });
  mk(84002, (a, i) => { i.computedStyle.visibility = 'hidden'; });
  mk(84003, (a) => { a.computedStyle.opacity = '0'; });
  mk(84004, (a) => { a.rect = { left: -400, top: 10, width: 160, height: 200 }; a.children[0].rect = { left: -400, top: 10, width: 160, height: 200 }; });
  const bgHidden = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-84005.html', { left: 10, top: 10, width: 160, height: 200 });
  pseudo(bgHidden, '::before', 'url(https://example.invalid/x.jpg)', { display: 'none' });
  doc.body.appendChild(bgHidden);
  const clipped = addAnchor(doc, 'https://www.wnacg.com/photos-index-aid-84006.html', { left: 1000, top: 700, width: 200, height: 200 });
  clipped.appendChild(addImg(doc, { left: 1000, top: 700, width: 200, height: 200 }));
  doc.body.appendChild(clipped);
  afterMount(h);
  assert.equal(h.visibleThumbButtons().length, 1, 'only the partially clipped, still visible anchor is rendered');
  assert.equal(h.thumbButtons().length, 2, 'offscreen record exists but its button is hidden');
  const button = h.visibleThumbButtons()[0];
  assert.equal(button.hidden, false);
  const x = parseInt(button.style.left, 10);
  const y = parseInt(button.style.top, 10);
  assert.ok(x >= 0 && x + 72 <= 1120, 'button stays inside the viewport horizontally: ' + x);
  assert.ok(y >= 0 && y + 30 <= 760, 'button stays inside the viewport vertically: ' + y);
  assert.ok(h.windowListenerTypes.includes('scroll') && h.windowListenerTypes.includes('resize'));
  assert.equal(h.windowListenerTypes.includes('click'), false, 'no global click interception');
  assert.equal(h.windowListenerTypes.includes('mousedown'), false);
  // Simulate the page scrolling the thumbnail out of view (layout boxes move), then resize.
  clipped.rect = { left: 1000, top: -400, width: 200, height: 200 };
  clipped.children[0].rect = { left: 1000, top: -400, width: 200, height: 200 };
  h.dispatchWindow('scroll');
  h.flushRaf();
  assert.equal(button.hidden, true);
  clipped.rect = { left: 1000, top: 700, width: 200, height: 200 };
  clipped.children[0].rect = { left: 1000, top: 700, width: 200, height: 200 };
  h.dispatchWindow('scroll'); h.flushRaf();
  assert.equal(button.hidden, false);
  h.setViewport(300, 300);
  h.dispatchWindow('resize'); h.flushRaf();
  assert.equal(button.hidden, true, 'after resize the offscreen button hides');
});

test('dynamic content: MutationObserver + rAF adds buttons for new thumbnails and removes them with the anchor', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  assert.equal(h.observerCount, 1);
  const opts = h.observerOptions[0];
  assert.equal(opts.childList, true);
  assert.equal(opts.subtree, true);
  assert.equal(opts.attributes, true);
  for (const attr of ['src', 'data-src', 'srcset', 'href', 'style', 'class', 'hidden']) assert.ok(opts.attributeFilter.includes(attr));
  assert.equal(h.thumbButtons().length, 0);
  const a1 = addAnchor(h.doc, 'https://www.wnacg.com/photos-index-aid-85001.html', { left: 10, top: 10, width: 160, height: 200 });
  a1.appendChild(addImg(h.doc, { left: 10, top: 10, width: 160, height: 200 }));
  h.doc.body.appendChild(a1);
  h.notifyMutation();
  assert.ok(h.rafPending > 0);
  assert.equal(h.thumbButtons().length, 0, 'nothing is built synchronously in the observer callback');
  h.flushRaf();
  assert.equal(h.thumbButtons().length, 1);
  const a2 = addAnchor(h.doc, 'https://www.wnacg.com/photos-index-aid-85002.html', { left: 200, top: 10, width: 160, height: 200 });
  a2.appendChild(addImg(h.doc, { left: 200, top: 10, width: 160, height: 200 }));
  h.doc.body.appendChild(a2);
  h.notifyMutation(); h.notifyMutation(); h.notifyMutation();
  h.flushRaf();
  assert.equal(h.thumbButtons().length, 2);
  h.notifyMutation(); h.notifyMutation(); h.flushRaf(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 2, 'repeat scheduling never duplicates buttons');
  h.doc.body.removeChild(a1);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 1);
  // Offscreen clamping: no timers are registered; only rAF is used.
  assert.doesNotMatch(SCRIPT_SOURCE, /setInterval\s*\(|setTimeout\s*\(|requestIdleCallback/);
  assert.match(SCRIPT_SOURCE, /requestAnimationFrame\(runThumbRaf\)/);
  assert.doesNotMatch(SCRIPT_SOURCE, /window\.addEventListener\(['"]click['"]|document\.addEventListener\(['"]click['"]/);
});

test('each thumbnail has independent in-flight state; one pending does not block another; same one cannot double-submit', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  const { anchors } = addWnacgListing(h, 2);
  afterMount(h);
  const b = h.thumbButtons();
  b[0].click();
  assert.equal(h.requestCount, 1);
  assert.equal(b[0].getAttribute('aria-disabled'), 'true');
  assert.equal(b[1].getAttribute('aria-disabled'), null);
  b[1].click();
  assert.equal(h.requestCount, 2);
  assert.equal(b[0].getAttribute('data-state'), 'pending');
  assert.equal(b[1].getAttribute('data-state'), 'pending');
  assert.equal(new URLSearchParams(h.requests[0].opts.data).get('url'), anchors[0].href);
  assert.equal(new URLSearchParams(h.requests[1].opts.data).get('url'), anchors[1].href);
  // Even if something forcibly re-enables the button, the per-record guard blocks another request.
  b[0].click();
  assert.equal(h.requestCount, 2);
  assert.equal(b[0].getAttribute('data-state'), 'pending');
  h.respond(0, OK202('run-A'));
  assert.equal(b[0].getAttribute('data-state'), 'accepted');
  assert.equal(b[0].getAttribute('aria-disabled'), 'true');
  assert.equal(b[1].getAttribute('data-state'), 'pending', 'the other in-flight record keeps its state');
  assert.equal(b[1].getAttribute('aria-disabled'), 'true');
  h.respond(1, { status: 429, responseText: JSON.stringify({ ok: false, error_code: 'rate_limited', message: 'slow down' }) });
  assert.equal(b[1].getAttribute('data-state'), 'failed');
  assert.equal(b[1].textContent, '提交失败');
  assert.equal(b[1].getAttribute('aria-disabled'), 'true');
  assert.match(h.statusText, /提交太频繁/);
  b[1].click();
  assert.equal(h.requestCount, 2, 'a failed submit stays locked; no retry');
  b[0].click();
  assert.equal(h.requestCount, 2, 'accepted submit stays locked too');
});

test('thumbnail response mapping: 202 runId, 401, non-JSON, timeout/error, and server text never parsed as HTML', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h, 1);
  afterMount(h);
  const b = h.thumbButtons()[0];
  b.click();
  h.respond(0, { status: 400, responseText: JSON.stringify({ ok: false, error: 'invalid_url', message: '<img src=x onerror=alert(1)> bad' }) });
  assert.equal(b.getAttribute('data-state'), 'failed');
  assert.match(h.statusText, /请求被拒绝（HTTP 400）/);
  assert.equal(h.dom.status.children.length, 0, 'server message is textContent, no injected nodes');
  assert.equal(h.statusText.includes('<img'), true, 'literal text is shown safely');
  b.click();
  assert.equal(h.requestCount, 1, '400 remains locked -> no retry');

  const h2 = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h2, 1); afterMount(h2);
  const b2 = h2.thumbButtons()[0];
  b2.click();
  h2.respond(0, { status: 401, responseText: JSON.stringify({ ok: false, error: 'unauthorized' }) });
  assert.match(h2.statusText, /令牌无效或已更新/);
  assert.equal(h2.statusText.includes(TEST_ENDPOINT_TOKEN), false);
  assert.equal(b2.getAttribute('data-state'), 'failed');
  b2.click(); assert.equal(h2.requestCount, 1);

  const h3 = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h3, 1); afterMount(h3);
  const b3 = h3.thumbButtons()[0];
  b3.click();
  h3.fire(0, 'timeout');
  assert.equal(b3.getAttribute('data-state'), 'unknown');
  assert.equal(b3.textContent, '待确认');
  assert.equal(b3.getAttribute('aria-disabled'), 'true');
  assert.match(h3.statusText, /结果未知/);
  assert.match(h3.statusText, /可能已受理/);
  assert.match(h3.statusText, /不要重复提交/);
  assert.equal(h3.requestCount, 1, 'timeout never auto-retries');
  b3.click();
  assert.equal(h3.requestCount, 1, 'timeout stays locked; no manual retry');

  const h4 = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h4, 1); afterMount(h4);
  const b4 = h4.thumbButtons()[0];
  b4.click();
  h4.fire(0, 'error');
  assert.equal(b4.getAttribute('data-state'), 'unknown');
  assert.equal(h4.requestCount, 1);
  b4.click(); assert.equal(h4.requestCount, 1);

  const h5 = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h5, 1); afterMount(h5);
  const b5 = h5.thumbButtons()[0];
  b5.click();
  h5.respond(0, { status: 202, responseText: '<html>not json</html>' });
  assert.equal(b5.getAttribute('data-state'), 'unknown');
  assert.doesNotMatch(h5.statusText, /已提交到 Dagu/);
  assert.match(h5.statusText, /无法确认|无法解析/);
  assert.equal(h5.requestCount, 1);
});

test('unconfigured thumbnail click prompts then sends the chosen href; cancel/invalid/stored-invalid send nothing', () => {
  let h = createHarness({ href: PAGE, prompts: ['  ' + TEST_ENDPOINT + '/  '] });
  addWnacgListing(h, 1); afterMount(h);
  const chosen = h.thumbButtons()[0];
  chosen.click();
  assert.equal(h.stats.prompts, 1);
  assert.equal(h.store.get('whc.endpointUrl'), TEST_ENDPOINT);
  assert.equal(h.promptCalls[0].defaultValue, '');
  assert.equal(h.requestCount, 1);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), h.doc.body.querySelectorAll('a[href]')[0].href);

  h = createHarness({ href: PAGE }); addWnacgListing(h, 1); afterMount(h);
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.stats.prompts, 1);
  assert.match(h.statusText, /已取消设置/);
  assert.equal(h.thumbButtons()[0].getAttribute('data-state'), 'idle');

  h = createHarness({ href: PAGE, prompts: ['https://evil.example/whc/abc', 'https://da.c.gatepro.cn/whc/'] });
  addWnacgListing(h, 1); afterMount(h);
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.store.size, 0);
  assert.match(h.statusText, /入口地址格式无效/);
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 0);
  assert.match(h.statusText, /入口地址格式无效/);

  h = createHarness({ href: PAGE, store: { 'whc.endpointUrl': 'https://evil.example/whc/abc' } });
  addWnacgListing(h, 1); afterMount(h);
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.stats.prompts, 0);
  assert.match(h.statusText, /已保存的入口地址格式无效/);
  assert.equal(h.thumbButtons()[0].getAttribute('data-state'), 'idle');
});

test('click reads the anchor href at click time; if the anchor no longer qualifies, no request is sent', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h, 1); afterMount(h);
  const anchor = h.doc.body.querySelectorAll('a[href]')[0];
  const next = 'https://www.wnacg.com/photos-index-aid-99999.html?changed=1#late';
  anchor.href = next;
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), next, 'reads the live anchor.href, not a cached href');
  h.respond(0, OK202());
  anchor.href = 'https://www.wnacg.com/albums.html';
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  assert.match(h.statusText, /不再是当前支持的投递目标/);
});

test('record removed while in flight settles safely and is cleaned up without throwing', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h, 1); afterMount(h);
  const anchor = h.doc.body.querySelectorAll('a[href]')[0];
  h.thumbButtons()[0].click();
  const recordButton = h.thumbButtons()[0];
  anchor.parentNode.removeChild(anchor);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 1, 'pending record is kept while its request is unresolved');
  assert.equal(recordButton.hidden, true);
  h.respond(0, { status: 202, responseText: JSON.stringify({ ok: true, runId: 'r-gone' }) });
  assert.equal(h.thumbButtons().length, 0, 'after settle the orphaned record/button is removed');
  assert.match(h.statusText, /r-gone/);
});

test('double init is still a no-op for both overlay and panel; only observer/rAF listeners are window-level', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h, 3); afterMount(h);
  const types = [...h.windowListenerTypes].sort();
  assert.deepEqual(types, ['resize', 'scroll', 'storage']);
  h.runAgain();
  assert.equal(h.thumbButtons().length, 3);
  assert.equal(h.observerCount, 1);
  assert.deepEqual([...h.windowListenerTypes].sort(), ['resize', 'scroll', 'storage']);
  assert.equal(h.doc.body.children.filter((n) => /^whc-userscript-/.test(n.id)).length, 1, 'only the legacy panel host is in body; overlay host is on documentElement');
  assert.equal(h.doc.documentElement.children.filter((n) => n.id === 'whc-userscript-thumbs-8e4b2d').length, 1);
});

test('all generated DOM uses textContent/attributes; overlay CSS is pointer-events:none except the small buttons', () => {
  const h = createHarness({ ...preset(), href: PAGE });
  addWnacgListing(h, 1); afterMount(h);
  assert.match(SCRIPT_SOURCE, /\.thumb-layer\s*\{[^}]*pointer-events:\s*none/);
  assert.match(SCRIPT_SOURCE, /\.thumb-button\s*\{[^}]*pointer-events:\s*auto\s*!important/);
  assert.match(SCRIPT_SOURCE, /:host\s*\{[^}]*pointer-events:\s*none\s*!important/);
  assert.match(SCRIPT_SOURCE, /z-index:\s*2147483646\s*!important/);
  assert.match(SCRIPT_SOURCE, /width:\s*72px;\s*height:\s*30px/);
  assert.match(SCRIPT_SOURCE, /\.thumb-button\[hidden\]\s*\{\s*display:\s*none\s*!important/);
  assert.doesNotMatch(SCRIPT_SOURCE, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
  assert.doesNotMatch(SCRIPT_SOURCE, /fetch\s*\(|XMLHttpRequest\b(?!.*GM_)/.source === '' ? /$^/ : /(?<!GM_)\bXMLHttpRequest\b/);
  assert.equal(h.thumbShadow().host, h.thumbHost());
  assert.equal(h.thumbHost().shadowRoot, null);
  const button = h.thumbButtons()[0];
  assert.equal(String(button.title || '').includes('WHC'), true, 'button has an explanatory title tooltip');
  assert.equal(button.style.width, undefined, 'width comes only from our shadow stylesheet, not inline page-visible styles');
});
