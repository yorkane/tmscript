// v1.1.1 tests for e-hentai standard compact listing rows (gltc): a per-row
// button on the visible title link, bound to the row's unique gallery anchor.
// Runs the REAL whc.user.js in the node:vm harness with mock GM_*; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, SCRIPT_SOURCE, TEST_ENDPOINT, TEST_ENDPOINT_TOKEN } from './harness.mjs';

const preset = () => ({ store: { 'whc.endpointUrl': TEST_ENDPOINT } });
const LIST = 'https://e-hentai.org/';
const OK202 = { status: 202, responseText: JSON.stringify({ ok: true, status: 'queued', runId: 'run-eh-row-1', message: 'queued' }) };

function addRow(doc, i, opts = {}) {
  const gid = opts.gid || String(4411000 + i);
  const token = opts.token || 'abcd' + String(100000 + i);
  const pageTop = 30 + i * 52;
  const tr = doc.createElement('tr');
  const td2 = doc.createElement('td'); td2.className = 'gl2c';
  const thumb = doc.createElement('div');
  thumb.className = 'glthumb';
  thumb.id = opts.thumbId !== undefined ? opts.thumbId : 'it' + gid;
  // Real g.css: .glthumb{visibility:hidden;position:absolute;width:260px}.
  // Geometry exists while the hover preview is invisible: never filtered by
  // styleHides for the row bypass, and never used as the button location.
  thumb.computedStyle = { display: 'flex', visibility: 'hidden', opacity: '1', backgroundImage: 'none' };
  thumb.rect = { left: 39, top: pageTop - 22, width: 264, height: 426 };
  const img = doc.createElement('img');
  img.computedStyle = { display: 'inline', visibility: 'hidden', opacity: '1', backgroundImage: 'none' };
  img.rect = { left: 46, top: pageTop - 14, width: 250, height: 366 };
  thumb.appendChild(img);
  td2.appendChild(thumb);
  tr.appendChild(td2);
  const td3 = doc.createElement('td'); td3.className = 'gl3c glname';
  td3.rect = { left: 303, top: pageTop, width: 783, height: 52 };
  const a = doc.createElement('a');
  a.href = 'https://e-hentai.org/g/' + gid + '/' + token + (opts.suffix || '/');
  a.rect = { left: 307, top: pageTop + 3, width: 774, height: 45 };
  a.className = 'gallery-link';
  td3.appendChild(a);
  let timg = null;
  if (opts.withTitleImg) {
    timg = doc.createElement('img');
    timg.rect = { left: 307, top: pageTop + 3, width: 200, height: 120 };
    a.appendChild(timg);
  }
  if (opts.extraAnchors) {
    for (const href of opts.extraAnchors) {
      const ex = doc.createElement('a');
      ex.href = href; ex.rect = { left: 307, top: pageTop + 3, width: 300, height: 45 };
      td3.appendChild(ex);
    }
  }
  tr.appendChild(td3);
  if (opts.extraAfter) {
    for (const href of opts.extraAfter) {
      const td = doc.createElement('td'); td.className = 'gl4c';
      const ex = doc.createElement('a'); ex.href = href; ex.rect = { left: 900, top: pageTop + 3, width: 120, height: 45 };
      td.appendChild(ex); tr.appendChild(td);
    }
  }
  return { tr, thumb, img, anchor: a, td3, timg };
}

function addEhTable(h, count = 25) {
  const doc = h.doc;
  const table = doc.createElement('table');
  table.className = 'itg gltc';
  const tbody = doc.createElement('tbody');
  const rows = [];
  for (let i = 0; i < count; i++) {
    const row = addRow(doc, i);
    tbody.appendChild(row.tr);
    rows.push(row);
  }
  table.appendChild(tbody);
  doc.body.appendChild(table);
  h.notifyMutation(); h.flushRaf();
  return { table, tbody, rows };
}

test('e-h standard gltc rows: 25 rows each get exactly one button bound to their own gallery href', () => {
  const h = createHarness({ ...preset(), href: LIST });
  const { rows } = addEhTable(h, 25);
  assert.equal(h.thumbButtons().length, 25, '25 records exist including below-the-fold rows');
  const visible = h.visibleThumbButtons();
  // 1120x760 viewport: rows at top 30+i*52 -> 14 fully/partly visible.
  assert.equal(visible.length, 14);
  assert.ok(h.thumbButtons().filter((b) => b.hidden).length === 11);
  const byLeft = visible.map((b) => parseInt(b.style.left, 10));
  assert.equal(new Set(byLeft).size, 1, 'all row buttons align at the title right edge');
  for (const b of h.thumbButtons()) assert.equal(b.textContent, '下载');
  // Button sits in the right-top corner of that row's visible title link.
  const b0 = h.thumbButtons()[0];
  const a0 = rows[0].anchor.rect;
  assert.equal(parseInt(b0.style.left, 10), a0.left + a0.width - 72 - 6);
  assert.equal(parseInt(b0.style.top, 10), a0.top + 3);
  // Click each of the 25 buttons in turn; every request targets its own row.
  h.flushRaf();
  for (let i = 0; i < 25; i++) {
    if (i === 14) { h.setViewport(1120, 2000); for (const r of rows) { for (const node of [r.tr, r.anchor, r.td3, r.thumb]) node.rect.top -= 0; } h.dispatchWindow('scroll'); h.flushRaf(); }
    const before = h.requestCount;
    assert.equal(h.thumbButtons()[i].hidden, false);
    h.thumbButtons()[i].click();
    assert.equal(h.requestCount, before + 1);
    const req = h.lastRequest.opts;
    assert.equal(req.method, 'POST');
    assert.equal(req.url, TEST_ENDPOINT);
    assert.deepEqual([...new URLSearchParams(req.data).keys()], ['url']);
    assert.equal(new URLSearchParams(req.data).get('url'), rows[i].anchor.href);
    assert.equal(req.headers['Content-Type'], 'application/x-www-form-urlencoded;charset=UTF-8');
    assert.equal(req.timeout, 20000);
    assert.equal(req.anonymous, true);
    h.respond(before, OK202);
    assert.equal(h.thumbButtons()[i].textContent, '已受理');
    assert.equal(h.thumbButtons()[i].lastClickEvent.defaultPrevented, true);
    assert.equal(h.thumbButtons()[i].lastClickEvent.propagationStopped, true);
  }
  assert.equal(h.thumbButtons().length, 25);
  assert.equal(h.thumbButtons().filter((b) => b.textContent === '已受理').length, 25);
});

test('e-h row binding rejects gid mismatch, missing anchors, ambiguous gallery links and non-gallery hrefs', () => {
  const h = createHarness({ ...preset(), href: LIST });
  const doc = h.doc; const table = doc.createElement('table'); table.className = 'itg gltc';
  const tbody = doc.createElement('tbody'); table.appendChild(tbody); doc.body.appendChild(table);
  const good = addRow(doc, 0); tbody.appendChild(good.tr);
  const mismatch = addRow(doc, 1, { thumbId: 'it9999999' }); tbody.appendChild(mismatch.tr);
  const noId = addRow(doc, 2, { thumbId: '' }); tbody.appendChild(noId.tr);
  const ambiguous = addRow(doc, 3, { extraAnchors: ['https://e-hentai.org/g/4411003/ffffffffffff/', 'https://e-hentai.org/g/4411004/eeeeeeeeeeee/'] }); tbody.appendChild(ambiguous.tr);
  const other = addRow(doc, 4, { gid: '4411004', token: 'abcd100004', extraAnchors: ['https://e-hentai.org/g/4411004/abcd100004/', 'https://e-hentai.org/g/4411004/abcd100004/'] }); tbody.appendChild(other.tr); // identical href repeated = not ambiguous
  const nongallery = addRow(doc, 5, { extraAnchors: ['https://example.com/profile/1'] }); tbody.appendChild(nongallery.tr);
  const plain = doc.createElement('tr'); const td = doc.createElement('td'); td.className = 'gl3c glname';
  const a = doc.createElement('a'); a.href = 'https://e-hentai.org/tag/whatever'; a.rect = { left: 10, top: 10, width: 300, height: 45 }; td.appendChild(a); plain.appendChild(td); tbody.appendChild(plain);
  h.notifyMutation(); h.flushRaf();
  // accepted: good (0), identical-href row (4), and row 5 whose extra link is
  // non-gallery (ignored; its single supported gallery anchor is unambiguous).
  assert.equal(h.thumbButtons().length, 3);
  h.thumbButtons()[0].click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), good.anchor.href);
  h.thumbButtons()[1].click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), other.anchor.href);
  h.thumbButtons()[2].click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), nongallery.anchor.href);
});

test('e-h row bypass only runs on e-hentai.org, and existing anchor-based thumbnail candidates win over the row fallback', () => {
  const h = createHarness({ ...preset(), href: LIST });
  const doc = h.doc; const table = doc.createElement('table'); table.className = 'itg gltc';
  const tbody = doc.createElement('tbody'); table.appendChild(tbody); doc.body.appendChild(table);
  const withImg = addRow(doc, 10, { withTitleImg: true }); tbody.appendChild(withImg.tr);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 1, 'one target must never get two buttons');
  // anchor contains a significant <img> -> normal img candidate (bottom placement) wins
  assert.equal(parseInt(h.thumbButtons()[0].style.top, 10), withImg.timg.rect.top + withImg.timg.rect.height - 30 - 6);
  assert.equal(parseInt(h.thumbButtons()[0].style.left, 10), withImg.timg.rect.left + withImg.timg.rect.width - 72 - 6);
  // Same table markup on a WNACG page must not produce e-h row buttons.
  const w = createHarness({ ...preset(), href: 'https://www.wnacg.com/albums.html' });
  const wt = w.doc.createElement('table'); wt.className = 'itg gltc';
  const wb = w.doc.createElement('tbody'); wt.appendChild(wb); w.doc.body.appendChild(wt);
  const wr = addRow(w.doc, 20); wb.appendChild(wr.tr);
  w.notifyMutation(); w.flushRaf();
  assert.equal(w.thumbButtons().length, 0);
});

test('e-h rows are picked up and dropped dynamically via MutationObserver', () => {
  const h = createHarness({ ...preset(), href: LIST });
  const doc = h.doc; const table = doc.createElement('table'); table.className = 'itg gltc';
  const tbody = doc.createElement('tbody'); table.appendChild(tbody); doc.body.appendChild(table);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 0);
  const r = addRow(doc, 30); tbody.appendChild(r.tr);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 1);
  h.thumbButtons()[0].click(); h.respond(0, OK202);
  assert.equal(h.thumbButtons()[0].textContent, '已受理');
  const r2 = addRow(doc, 31); tbody.appendChild(r2.tr);
  h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 2);
  // removing the first row cleans up its record/button
  tbody.removeChild(r.tr); h.notifyMutation(); h.flushRaf();
  assert.equal(h.thumbButtons().length, 1);
  assert.equal(new URLSearchParams((h.thumbButtons()[0].click(), h.lastRequest.opts.data)).get('url'), r2.anchor.href);
});

test('e-h row button: in-flight per row, 202 shows runId, pending row blocks repeat and another row stays usable', () => {
  const h = createHarness({ ...preset(), href: LIST });
  const { rows } = addEhTable(h, 3);
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1);
  assert.equal(h.thumbButtons()[0].textContent, '提交中…');
  assert.equal(h.thumbButtons()[0].getAttribute('aria-disabled'), 'true');
  h.thumbButtons()[0].click();
  assert.equal(h.requestCount, 1, 'same row button must not double-submit while pending');
  h.thumbButtons()[1].click();
  assert.equal(h.requestCount, 2, 'another row can submit independently');
  h.respond(0, OK202);
  assert.equal(h.thumbButtons()[0].textContent, '已受理');
  assert.equal(h.thumbButtons()[1].textContent, '提交中…');
  assert.match(h.statusText, /runId: run-eh-row-1/);
  h.respond(1, { status: 429, responseText: JSON.stringify({ ok: false, message: 'rate limited' }) });
  assert.equal(h.thumbButtons()[1].textContent, '提交失败');
  assert.equal(h.thumbButtons()[1].getAttribute('aria-disabled'), 'true');
  const before = h.requestCount;
  h.thumbButtons()[0].click(); h.thumbButtons()[1].click();
  assert.equal(h.requestCount, before, 'accepted/failed rows remain locked');
  h.thumbButtons()[2].click(); h.fire(2, 'timeout');
  assert.equal(h.thumbButtons()[2].textContent, '待确认');
  assert.match(h.statusText, /结果未知/);
});

test('e-h row buttons keep normal title links navigable and use an unchanged absolute href', () => {
  const h = createHarness({ ...preset(), href: LIST });
  const { rows } = addEhTable(h, 1);
  // Anchor default click is not prevented by the script: no global click listener.
  assert.deepEqual(h.windowListenerTypes.sort(), ['resize', 'scroll', 'storage']);
  assert.equal(rows[0].anchor.listeners.get('click'), undefined);
  const a = rows[0].anchor;
  a.href = 'https://e-hentai.org/g/4411000/abcd100000/?nw=session&x=%E4%B8%AD#page';
  h.notifyMutation(); h.flushRaf();
  h.thumbButtons()[0].click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), a.href);
  assert.equal(h.location.href, LIST);
});

test('static: e-h row path never reads visible text or removes hidden previews', () => {
  const s = SCRIPT_SOURCE;
  assert.match(s, /^\/\/ @version\s+1\.3\.0$/m);
  assert.equal((s.match(/function scanEhentaiRows/g) || []).length, 1);
  assert.match(s, /table\.itg\.gltc \.glthumb/);
  assert.match(s, /td\.gl3c\.glname a\[href\]/);
  assert.doesNotMatch(s, /style\.visibility\s*=|removeAttribute\(['"]style|show_image_pane\(/);
});
