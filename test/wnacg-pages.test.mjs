// v1.1.2: numbered WNACG photo pages (`photos-index-page-5-aid-N.html`, `photos-slide-page-...`).
// Runs the REAL whc.user.js in the node:vm mock harness; no network, no token.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, TEST_ENDPOINT } from './harness.mjs';

const preset = () => ({ store: { 'whc.endpointUrl': TEST_ENDPOINT } });
const PAGE5 = 'https://www.wnacg.com/photos-index-page-5-aid-414198.html';
const OK202 = { status: 202, responseText: JSON.stringify({ ok: true, status: 'queued', runId: 'run-page5-1' }) };

function addAnchor(doc, href, rect) {
  const a = doc.createElement('a');
  a.href = href;
  if (rect) a.rect = rect;
  return a;
}
function addImg(doc, rect) {
  const im = doc.createElement('img');
  im.rect = rect;
  return im;
}
function attachCover(doc, href, rect) {
  const a = addAnchor(doc, href, rect);
  const cover = doc.createElement('div');
  cover.rect = rect;
  cover.appendChild(addImg(doc, rect));
  a.appendChild(cover);
  return a;
}
function afterMount(h) {
  h.notifyMutation();
  h.flushRaf();
}

test('v1.1.2 page-qualified WNACG URL: main panel accepts and POSTs the exact current href (page 5, 1..999999, slide, bare domain, query/hash/slash)', () => {
  const hrefs = [
    PAGE5,
    'https://wnacg.com/photos-slide-page-999999-aid-414198.html',
    'https://www.wnacg.com/photos-index-page-1-aid-0414198.html/?from=page#p5',
    'https://www.wnacg.com/photos-index-page-42-aid-414198.html?x=1&y=%E4%B8%AD#frag'
  ];
  for (const href of hrefs) {
    const h = createHarness({ ...preset(), href });
    afterMount(h);
    assert.equal(h.dom.override.hidden, true, 'page-qualified URL is recognized as supported');
    assert.match(h.statusText, /入口地址已设置/);
    h.dom.submit.click();
    assert.equal(h.requestCount, 1);
    const o = h.lastRequest.opts;
    assert.equal(o.method, 'POST');
    assert.equal(o.url, TEST_ENDPOINT);
    assert.deepEqual({ ...o.headers }, { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' });
    assert.equal(o.data, 'url=' + encodeURIComponent(href));
    assert.deepEqual([...new URLSearchParams(o.data).keys()], ['url']);
    assert.equal(o.timeout, 20000);
    assert.equal(o.anonymous, true);
    assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
    h.respond(0, OK202);
    assert.equal(h.statusKind, 'success');
    assert.match(h.statusText, /runId: run-page5-1/);
  }
});

test('v1.1.2 WNACG page-qualified forms stay narrow: malformed, page 0, 7 digits, download-index-page, view-id, feed, comment, http/credentials rejected without request', () => {
  const rejected = [
    'https://www.wnacg.com/photos-index-page-0-aid-414198.html',
    'https://www.wnacg.com/photos-index-page-1000000-aid-414198.html',
    'https://www.wnacg.com/photos-index-page--aid-414198.html',
    'https://www.wnacg.com/photos-index-page-abc-aid-414198.html',
    'https://www.wnacg.com/photos-index-page-5-aid-414198.html/extra',
    'https://www.wnacg.com/download-index-page-5-aid-414198.html',
    'https://www.wnacg.com/photos-view-id-36962163.html',
    'https://www.wnacg.com/feed-index-aid-414198.html',
    'https://www.wnacg.com/comment-index-aid-414198.html',
    'https://www.wnacg.com/photos-index-page-5-aid-414198.htm',
    'http://www.wnacg.com/photos-index-page-5-aid-414198.html',
    'https://user:pass@www.wnacg.com/photos-index-page-5-aid-414198.html'
  ];
  for (const href of rejected) {
    const h = createHarness({ ...preset(), href });
    afterMount(h);
    h.dom.submit.click();
    assert.equal(h.requestCount, 0, 'must not POST unsupported page: ' + href);
    if (href.includes('user:pass@')) {
      // isWebUrl() rejects credentials outright, so even the override is refused.
      assert.equal(h.statusKind, 'error');
      assert.match(h.statusText, /无法投递/);
      h.dom.override.click();
      assert.equal(h.requestCount, 0);
      continue;
    }
    assert.equal(h.dom.override.hidden, false, 'offers override only as an explicit second step: ' + href);
    assert.match(h.statusText, /当前页面暂不支持直接投递/);
    // The explicit override is still available for future backend pages, but must not be clicked automatically.
    h.dom.override.click();
    assert.equal(h.requestCount, 1);
    assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), href);
  }
});

test('v1.1.2 same album page variants dedupe to one button (submitted href preserved), different albums each get their own button', () => {
  const h = createHarness({ ...preset(), href: PAGE5 });
  const doc = h.doc;
  const p5 = attachCover(doc, 'https://www.wnacg.com/photos-index-page-5-aid-414198.html?from=same#one', { left: 10, top: 10, width: 180, height: 270 });
  const base = attachCover(doc, 'https://www.wnacg.com/photos-index-aid-414198.html', { left: 200, top: 10, width: 180, height: 200 });
  const slide = attachCover(doc, 'https://wnacg.com/photos-slide-page-2-aid-0414198.html', { left: 400, top: 10, width: 180, height: 190 });
  const other = attachCover(doc, 'https://www.wnacg.com/photos-index-aid-414197.html', { left: 10, top: 300, width: 180, height: 270 });
  doc.body.appendChild(p5); doc.body.appendChild(base); doc.body.appendChild(slide); doc.body.appendChild(other);
  afterMount(h);
  assert.equal(h.thumbButtons().length, 2, 'one button for album 414198 (all page variants), one for 414197');
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  // The largest visual layer is the page-5 anchor (180x270) -> that anchor's href is submitted unchanged (query/hash included).
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), 'https://www.wnacg.com/photos-index-page-5-aid-414198.html?from=same#one');
  h.thumbButtons()[1].click();
  assert.equal(h.requestCount, 2);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), other.href);
});

test('v1.1.2 real page-5 shape: recommendation covers get per-album buttons, 36 view-id anchors / paginator / feed get none; main panel still submits page5', () => {
  const h = createHarness({ ...preset(), href: PAGE5 });
  const doc = h.doc;
  // 12 pic_box anchors with 24 duplicate view-id images (rejected by classifySource).
  for (let i = 0; i < 24; i++) {
    const a = addAnchor(doc, 'https://www.wnacg.com/photos-view-id-' + (36962163 + i) + '.html', { left: 10 + (i % 4) * 240, top: 400 + Math.floor(i / 4) * 300, width: 220, height: 300 });
    a.appendChild(addImg(doc, { left: 10 + (i % 4) * 240, top: 400 + Math.floor(i / 4) * 300, width: 220, height: 300 }));
    doc.body.appendChild(a);
  }
  // 6 related-album recommendation anchors (ar_item > .ar_cover > img).
  const recs = [414197, 414201, 414200, 414196, 414194, 414156];
  const recAnchors = recs.map((id, i) => {
    const a = attachCover(doc, 'https://www.wnacg.com/photos-index-aid-' + id + '.html', { left: 700 + i * 40, top: 10, width: 160, height: 210 });
    doc.body.appendChild(a);
    return a;
  });
  // 11 page-number links (current page is a span), feed, comments and other menu links: text-only.
  for (const p of [1, 2, 3, 4, 6, 7, 8, 9, 42]) {
    const a = addAnchor(doc, 'https://www.wnacg.com/photos-index-page-' + p + '-aid-414198.html', { left: 10, top: 100 + p * 20, width: 30, height: 20 });
    a.textContent = String(p);
    doc.body.appendChild(a);
  }
  for (const path of ['feed-index-aid-414198.html', 'comment-index-aid-414198.html']) {
    const a = addAnchor(doc, 'https://www.wnacg.com/' + path, { left: 300, top: 100, width: 200, height: 24 });
    a.textContent = 'link';
    doc.body.appendChild(a);
  }
  afterMount(h);
  assert.equal(h.thumbButtons().length, 6, 'one button per related album; no button for view-id images or paginator/text links');
  assert.equal(h.thumbButtons().every((b) => !b.hidden), true);
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(h.lastRequest.opts.data, 'url=' + encodeURIComponent(PAGE5));
});

test('v1.1.2 current page-5 thumbnail button submits its page-qualified href (no need to switch to base album)', () => {
  const h = createHarness({ ...preset(), href: PAGE5 });
  const doc = h.doc;
  const a = attachCover(doc, 'https://www.wnacg.com/photos-slide-page-5-aid-414198.html?x=1#p5', { left: 10, top: 10, width: 180, height: 270 });
  doc.body.appendChild(a);
  afterMount(h);
  assert.equal(h.thumbButtons().length, 1);
  const c = h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), a.href);
  assert.equal(h.lastRequest.opts.data, 'url=' + encodeURIComponent(a.href));
  assert.equal(h.thumbButtons()[0].textContent, '提交中…');
  h.respond(0, OK202);
  assert.equal(h.thumbButtons()[0].textContent, '已受理');
});
