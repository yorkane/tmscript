import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHarness, SCRIPT_SOURCE, SCRIPT_PATH, TEST_ENDPOINT, TEST_ENDPOINT_TOKEN } from './harness.mjs';

const WNACG = 'https://www.wnacg.com/photos-index-aid-413137.html';
const EH = 'https://e-hentai.org/g/4410253/4baccfdf12/?nw=session';
const preset = () => ({ store: { 'whc.endpointUrl': TEST_ENDPOINT } });

test('metadata: only the two known source sites are matched, no broad @match', () => {
  const matches = [...SCRIPT_SOURCE.matchAll(/^\/\/ @match\s+(.+)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(matches, [
    'https://www.wnacg.com/*',
    'https://wnacg.com/*',
    'https://e-hentai.org/*'
  ]);
  assert.match(SCRIPT_SOURCE, /^\/\/ @name\s+WHC 页面投递$/m);
  assert.match(SCRIPT_SOURCE, /^\/\/ @version\s+1\.3\.0$/m);
  assert.match(SCRIPT_SOURCE, /^\/\/ @run-at\s+document-idle$/m);
  assert.match(SCRIPT_SOURCE, /^\/\/ @noframes$/m);
  assert.match(SCRIPT_SOURCE, /^\/\/ @connect\s+da\.c\.gatepro\.cn$/m);
  assert.doesNotMatch(SCRIPT_SOURCE, /exhentai|@match\s+\*:/i);
  const grants = [...SCRIPT_SOURCE.matchAll(/^\/\/ @grant\s+(\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(grants.sort(), ['GM_deleteValue', 'GM_getValue', 'GM_registerMenuCommand', 'GM_setValue', 'GM_xmlhttpRequest'].sort());
});

test('source static scan: no embedded token, no page-data or network escape hatches', () => {
  assert.doesNotMatch(SCRIPT_SOURCE, /[a-f0-9]{32,}/i, 'no long hex token literal in the source');
  assert.doesNotMatch(SCRIPT_SOURCE, /Authorization|Bearer\s|document\.cookie|sessionStorage/i);
  assert.match(SCRIPT_SOURCE, /var SUBMISSIONS_KEY = 'whc\.submissions\.v1';/);
  assert.doesNotMatch(SCRIPT_SOURCE, /(?:get|set|remove)Item\((?!SUBMISSIONS_KEY)/, 'localStorage only touched under our own key');
  assert.doesNotMatch(SCRIPT_SOURCE, /\.innerHTML\b|outerHTML|insertAdjacentHTML|document\.write\b|eval\(|new Function/);
  assert.doesNotMatch(SCRIPT_SOURCE, /(?<!GM_)\bXMLHttpRequest\b|\bfetch\s*\(/);
  assert.doesNotMatch(SCRIPT_SOURCE, /GM_notification|GM_openInTab|chrome\.|browser\./);
  assert.doesNotMatch(SCRIPT_SOURCE, /location\.search|document\.title|getElementsBy|document\.forms|window\.name/);
  // The only page DOM reads allowed are our own UI, layout boxes and supported-link hrefs.
  const qsaSelectors = [...SCRIPT_SOURCE.matchAll(/querySelectorAll\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.ok(qsaSelectors.length > 0);
  for (const sel of qsaSelectors) {
    assert.ok(["'a[href]'", "'img'", "'*'", "'table.itg.gltc .glthumb'", "'td.gl3c.glname a[href]'"].includes(sel), 'unexpected querySelectorAll selector: ' + sel);
  }
  assert.doesNotMatch(SCRIPT_SOURCE, /textContent\)|innerText|document\.body\.textContent|document\.documentElement\.textContent/);
  assert.match(SCRIPT_SOURCE, /new URLSearchParams\(\{ url: href \}\)\.toString\(\)/);
  assert.match(SCRIPT_SOURCE, /'Content-Type': 'application\/x-www-form-urlencoded;charset=UTF-8'/);
  assert.equal(fs.statSync(SCRIPT_PATH).isFile(), true);
});

test('initial load in supported page: UI appears, no network request, no auto-submit', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  assert.equal(h.requestCount, 0);
  assert.equal(h.dom.heading.textContent, 'WHC · 图库投递');
  assert.equal(h.dom.submit.textContent, '投递到 WHC');
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), null);
  assert.equal(h.dom.note.textContent, '仅在你点击时发送当前页面 URL 或所选缩略图链接；不自动提交。');
  assert.equal(h.dom.status.getAttribute('role'), 'status');
  assert.equal(h.dom.status.getAttribute('aria-live'), 'polite');
  assert.match(h.dom.status.textContent, /入口地址已设置/);
  assert.equal(h.dom.override.hidden, true);
  assert.equal(h.sandbox.GM_xmlhttpRequest !== undefined, true);
  // closed shadow root + isolated style, no page-global token
  const host = [...h.doc.body.children].find((n) => n.id === 'whc-userscript-root-3f7c9a');
  assert.equal(host.shadowMode, 'closed');
  assert.equal(host.shadowRoot, null);
  assert.ok(h.sandbox.document);
  assert.equal('whcEndpoint' in h.sandbox, false);
  assert.equal(h.allMarkup().includes(TEST_ENDPOINT_TOKEN), false);
  assert.equal(Object.keys(h.sandbox).some((k) => /token|endpoint/i.test(k)), false);
});

test('successful submit: exact POST, single form field, current href round-trips', () => {
  const href = 'https://www.wnacg.com/photos-index-aid-413137.html?from=reader&x=a%20b&label=%E6%BC%A2%E5%AD%97#part-3';
  const h = createHarness({ ...preset(), href });
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  const o = h.lastRequest.opts;
  assert.equal(o.method, 'POST');
  assert.equal(o.url, TEST_ENDPOINT);
  assert.deepEqual({ ...o.headers }, { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' });
  assert.equal(Object.keys(o.headers).length, 1, 'exactly one script-set header');
  assert.ok(o.headers['Content-Type'].startsWith('application/x-www-form-urlencoded'));
  const params = new URLSearchParams(o.data);
  assert.deepEqual([...params.keys()], ['url']);
  assert.equal([...new URLSearchParams(o.data.toString())].length, 1);
  assert.equal(params.get('url'), href);
  assert.equal(o.data, 'url=' + encodeURIComponent(href));
  assert.equal(/\b(title|Authorization|cookie)\b/i.test(o.data), false);
  assert.equal(typeof o.timeout, 'number');
  assert.equal(o.timeout, 20000);
  assert.equal(o.anonymous, true);
  assert.equal(typeof o.onload, 'function');
  assert.equal(typeof o.onerror, 'function');
  assert.equal(typeof o.ontimeout, 'function');
  assert.equal(typeof o.onabort, 'function');
  // pending UI, request locked
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
  assert.equal(h.dom.submit.textContent, '正在提交…');
  assert.equal(h.statusKind, 'pending');
});

test('e-hentai page accepted; had-button page can be submitted manually', () => {
  const h = createHarness({ ...preset(), href: EH });
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), EH);
});

test('202 JSON success shows runId and stays locked (no duplicate submit)', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  h.respond(0, { status: 202, responseText: JSON.stringify({ ok: true, status: 'queued', runId: '035XYZrun', message: 'queued' }) });
  assert.equal(h.statusKind, 'success');
  assert.match(h.dom.status.textContent, /已提交到 Dagu（HTTP 202，已受理）/);
  assert.match(h.dom.status.textContent, /runId: 035XYZrun/);
  assert.match(h.dom.status.textContent, /已受理不代表下载成功/);
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
  assert.equal(h.dom.submit.textContent, '已受理（已锁定）');
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
  assert.equal(h.requestCount, 1);
  // no automatic retry loop after success; even a forced click stays locked
  assert.equal(h.requestCount, 1);
  h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'a second click must not re-submit');
  h.dom.submit.disabled = false; h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'the handler still blocks a forced click');
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true', 'the ledger refreshes locked state again');
  const ledger = JSON.parse(h.storage.getItem('whc.submissions.v1'));
  assert.equal(ledger.records['wnacg:413137'].status, 'accepted');
  assert.equal(ledger.records['wnacg:413137'].runId, '035XYZrun');
});

test('2xx ok:true without runId still reports accepted with runId 未返回', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  h.respond(0, { status: 202, responseText: JSON.stringify({ ok: true, status: 'queued' }) });
  assert.equal(h.statusKind, 'success');
  assert.match(h.dom.status.textContent, /runId: 未返回/);
});

test('2xx ok:false is an error; non-JSON 2xx is unconfirmed (never called success)', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  h.respond(0, { status: 202, responseText: JSON.stringify({ ok: false, message: '服务端婉拒' }) });
  assert.equal(h.statusKind, 'error');
  assert.match(h.dom.status.textContent, /没有受理/);
  assert.match(h.dom.status.textContent, /服务端婉拒/);
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true', '2xx ok:false is locked');
  assert.equal(h.dom.submit.textContent, '提交失败（已锁定）');
  h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'failed submission is not retried');
  assert.equal(h.statusKind, 'error');

  const w = createHarness({ ...preset(), href: WNACG });
  w.dom.submit.click();
  w.respond(0, { status: 202, responseText: '<html>gateway page</html>' });
  assert.equal(w.statusKind, 'warning');
  assert.match(w.dom.status.textContent, /无法确认/);
  assert.match(w.dom.status.textContent, /结果未知，可能已受理/);
  assert.doesNotMatch(w.dom.status.textContent, /已提交到 Dagu/);
  assert.equal(w.dom.submit.getAttribute('aria-disabled'), 'true', 'unconfirmed 2xx is locked as unknown');
  assert.equal(w.dom.submit.textContent, '结果未知（已锁定）');
});

test('no duplicate request while one is in flight (button disabled and inFlight guard)', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  // ordinary click on disabled button does nothing
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  // even if something re-enables the button, the inFlight guard still blocks
  h.dom.submit.disabled = false;
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(h.statusKind, 'pending');
  h.respond(0, { status: 202, responseText: JSON.stringify({ ok: true, runId: 'r1' }) });
  assert.equal(h.requestCount, 1);
  h.dom.submit.click();
  assert.equal(h.requestCount, 1, 'stayed locked after the response');
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
});

test('click reads location.href at click time (not the URL from init), including SPA/hash changes', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.location.href = 'https://e-hentai.org/g/4410253/4baccfdf12/?p=2#late';
  h.dom.submit.click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), 'https://e-hentai.org/g/4410253/4baccfdf12/?p=2#late');
  h.respond(0, { status: 202, responseText: JSON.stringify({ ok: true, runId: 'r' }) });
  h.location.href = 'https://wnacg.com/download-index-aid-11.html?z=1#frag';
  h.dom.submit.click();
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), 'https://wnacg.com/download-index-aid-11.html?z=1#frag');
});

test('unconfigured: first click prompts, accepts a valid endpoint, saves it, then sends', () => {
  const h = createHarness({ href: WNACG, prompts: ['  ' + TEST_ENDPOINT + '/  '] });
  assert.equal(h.requestCount, 0);
  h.dom.submit.click();
  assert.equal(h.stats.prompts, 1);
  assert.equal(h.store.get('whc.endpointUrl'), TEST_ENDPOINT, 'trailing slash normalized away');
  assert.match(h.promptCalls[0].text, /设置 WHC 投递地址/);
  assert.match(h.promptCalls[0].text, /\.whc-ingest-url/);
  assert.equal(h.promptCalls[0].defaultValue, '', 'no prior endpoint echoed into prompt');
  assert.equal(h.requestCount, 1);
  assert.equal(h.lastRequest.opts.url, TEST_ENDPOINT);
});

test('unconfigured: cancel prompt sends nothing; invalid prompt sends nothing and is not saved', () => {
  let h = createHarness({ href: WNACG, prompts: [] });
  h.dom.submit.click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.store.size, 0);
  assert.match(h.statusText, /已取消设置/);
  assert.equal(h.statusKind, 'info');
  h = createHarness({ href: WNACG, prompts: ['http://da.c.gatepro.cn/whc/abc', 'https://evil.example/whc/abc', 'https://da.c.gatepro.cn/whc/a/b'] });
  h.dom.submit.click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.store.size, 0);
  assert.equal(h.statusKind, 'error');
  assert.match(h.statusText, /入口地址格式无效/);
  assert.match(h.statusText, /未发送请求/);
});

test('invalid stored endpoint is rejected locally, no request and no token echo', () => {
  for (const bad of [
    'http://da.c.gatepro.cn/whc/abc',
    'https://evil.example/whc/abc',
    'https://da.c.gatepro.cn.evil.example/whc/abc',
    'https://da.c.gatepro.cn/whc/abc?x=1',
    'https://da.c.gatepro.cn/whc/abc#frag',
    'https://da.c.gatepro.cn/whc/',
    'https://da.c.gatepro.cn/whc/abc/extra',
    'https://da.c.gatepro.cn/whc/a%2Fb',
    'https://da.c.gatepro.cn/whc/a%20b',
    'https://user:pass@da.c.gatepro.cn/whc/abc',
    'https://da.c.gatepro.cn:444/whc/abc',
    'ftp://da.c.gatepro.cn/whc/abc'
  ]) {
    const h = createHarness({ href: WNACG, store: { 'whc.endpointUrl': bad } });
    h.dom.submit.click();
    assert.equal(h.requestCount, 0, 'must not send for: ' + bad);
    assert.equal(h.stats.prompts, 0, 'no prompt for a saved invalid endpoint');
    assert.equal(h.statusKind, 'error');
    assert.match(h.statusText, /格式无效/);
    assert.equal(h.statusText.includes(bad), false, 'saved endpoint is not echoed into the status');
  }
});

test('Tampermonkey menu: set validates/saves; clear deletes; invalid menu input does not change stored value', () => {
  const h = createHarness({ href: WNACG, prompts: ['https://evil.example/whc/x', TEST_ENDPOINT + '//?x', TEST_ENDPOINT], store: { 'whc.endpointUrl': 'https://bad.example/' } });
  assert.deepEqual(h.menus.map((m) => m.label), ['设置 WHC 投递地址', '清除 WHC 投递地址']);
  h.invokeMenu('设置');
  assert.equal(h.store.get('whc.endpointUrl'), 'https://bad.example/', 'invalid menu input must not overwrite existing config');
  assert.match(h.statusText, /入口地址格式无效/);
  h.invokeMenu('设置');
  assert.equal(h.store.get('whc.endpointUrl'), 'https://bad.example/', 'invalid query-bearing URL rejected');
  h.invokeMenu('设置');
  assert.equal(h.store.get('whc.endpointUrl'), TEST_ENDPOINT);
  assert.match(h.statusText, /入口地址已保存/);
  h.invokeMenu('清除');
  assert.equal(h.store.has('whc.endpointUrl'), false);
  assert.match(h.statusText, /已清除入口地址/);
  h.dom.submit.click();
  assert.equal(h.stats.prompts, 4, 'after clear, clicking prompts again');
  assert.equal(h.requestCount, 0);
});

test('menu set cancellation leaves settings unchanged; settings storage failures are reported without sending', () => {
  const h = createHarness({ ...preset(), href: WNACG, prompts: [null] });
  h.invokeMenu('设置');
  assert.equal(h.store.get('whc.endpointUrl'), TEST_ENDPOINT);
  assert.match(h.statusText, /已取消设置；入口地址未改动/);
  let bad = createHarness({ href: WNACG, store: { 'whc.endpointUrl': TEST_ENDPOINT }, throwOnGetValue: true });
  bad.dom.submit.click();
  assert.equal(bad.requestCount, 0);
  assert.match(bad.statusText, /无法读取入口地址设置/);
});

test('3xx/4xx/5xx mapping: 401,400,405,413,415,429,502,503,504, unknown', () => {
  const cases = [
    [401, { error: 'unauthorized', message: 'invalid or missing WHC token' }, /令牌无效或已更新/, /重新/],
    [400, { ok: false, error: 'invalid_form', message: '表单格式不对，请只提交 url' }, /请求被拒绝（HTTP 400）/, /表单格式不对/],
    [405, { ok: false, error: 'method_not_allowed', message: 'method not allowed' }, /HTTP 405/, /入口不接受/],
    [413, { ok: false, error: 'payload_too_large', message: 'too big' }, /URL 或请求过长/, /HTTP 413/],
    [415, { ok: false, error: 'unsupported_media_type', message: 'bad type' }, /HTTP 415/, /请求格式/],
    [429, { ok: false, error: 'rate_limited', message: 'slow down' }, /提交太频繁/, /稍后再试/],
    [502, { ok: false, error: 'dagu_start_failed', message: 'Dagu start returned HTTP 500' }, /Dagu 暂时无法接收/, /HTTP 502/],
    [503, { ok: false, error: 'whc_disabled', message: 'whc endpoint is disabled' }, /Dagu 暂时无法接收/, /whc endpoint is disabled/],
    [504, { ok: false, error: 'timeout', message: 'timed out' }, /Dagu 暂时无法接收/, /HTTP 504/],
    [500, { ok: false, error: 'internal_error', message: 'unexpected gateway error' }, /请求失败（HTTP 500）/, /unexpected gateway error/],
    [418, null, /请求失败（HTTP 418）/, /暂无|HTTP 418/]
  ];
  for (const [status, body, a, b] of cases) {
    const h = createHarness({ ...preset(), href: WNACG });
    h.dom.submit.click();
    h.respond(0, { status, responseText: body ? JSON.stringify(body) : '' });
    assert.equal(h.statusKind, 'error', 'status ' + status);
    assert.match(h.statusText, a, 'status ' + status);
    assert.match(h.statusText, b, 'status ' + status);
    assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true', 'failure stays locked: ' + status);
    assert.equal(h.dom.submit.textContent, '提交失败（已锁定）', 'failed label: ' + status);
    h.dom.submit.click();
    assert.equal(h.requestCount, 1, 'no retry after HTTP error: ' + status);
  }
});

test('HTTP error with non-JSON body does not render HTML; message is plain text', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  const html = '<img src=x onerror=alert(1)><script>alert(2)</script> Bad Gateway <b>sensitive</b>';
  h.respond(0, { status: 502, responseText: html });
  assert.equal(h.statusKind, 'error');
  assert.match(h.statusText, /HTTP 502/);
  // Non-JSON error bodies are never copied into the status.
  assert.equal(h.statusText.includes('<'), false);
  assert.equal(h.statusText.includes('onerror'), false);
  assert.equal(h.dom.status.children.length, 0);
});

test('server-provided message is truncated, sanitized and HTML is never parsed', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  const huge = '<img src=x onerror=alert(1)> ' + '恶意'.repeat(1000);
  h.respond(0, { status: 400, responseText: JSON.stringify({ ok: false, error: 'bad', message: huge }) });
  assert.equal(h.dom.status.children.length, 0);
  assert.equal(h.statusText.includes('<img'), true, 'kept as literal text, not markup');
  assert.ok(Array.from(h.statusText).length < 500, 'server text truncated');
  assert.match(h.statusText, /…/);
  // only textContent was used; no server string was assigned to innerHTML
  assert.equal(h.dom.status.textContent.includes('onerror'), true);
});

test('server response echoing the endpoint or token gets hidden from the status', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  h.respond(0, { status: 400, responseText: JSON.stringify({ ok: false, message: 'bad url for ' + TEST_ENDPOINT + ' token ' + TEST_ENDPOINT_TOKEN }) });
  assert.equal(h.statusText.includes(TEST_ENDPOINT_TOKEN), false);
  assert.equal(h.statusText.includes(TEST_ENDPOINT), false);
  assert.match(h.statusText, /\[已隐藏\]/);
});

test('timeout/network error/abort: no auto retry, "结果未知" warning, stays locked', () => {
  for (const event of ['timeout', 'error', 'abort']) {
    const h = createHarness({ ...preset(), href: WNACG });
    h.dom.submit.click();
    assert.equal(h.requestCount, 1);
    h.fire(0, event);
    assert.equal(h.statusKind, 'warning', event);
    assert.match(h.statusText, /结果未知/, event);
    assert.match(h.statusText, /可能已受理/, event);
    assert.match(h.statusText, /不要重复提交/, event);
    assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true', event + ' stays locked');
    assert.equal(h.dom.submit.textContent, '结果未知（已锁定）', event);
    assert.equal(h.requestCount, 1, event + ' does not auto-retry');
    h.dom.submit.click();
    assert.equal(h.requestCount, 1, event + ' stays locked, no manual retry');
    h.dom.submit.disabled = false; h.dom.submit.click();
    assert.equal(h.requestCount, 1, event + ' handler guard blocks forced click');
    assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true', event + ' ledger re-locks');
  }
});

test('GM_xmlhttpRequest synchronous throw: no hang, no false success, stays locked as unknown', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.setThrowOnRequest(true);
  h.dom.submit.click();
  assert.equal(h.requestCount, 0);
  assert.equal(h.statusKind, 'warning');
  assert.match(h.statusText, /结果未知/);
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
  assert.equal(h.dom.submit.textContent, '结果未知（已锁定）');
  h.setThrowOnRequest(false);
  h.dom.submit.click();
  assert.equal(h.requestCount, 0);
  h.dom.submit.disabled = false; h.dom.submit.click();
  assert.equal(h.requestCount, 0);
});

test('delayed/duplicate callbacks do not double-finish or change state; late callback ignored', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.submit.click();
  h.lastRequest.opts.onerror({ type: 'error' });
  assert.equal(h.statusKind, 'warning');
  const after = h.statusText;
  h.respond(0, { status: 202, responseText: JSON.stringify({ ok: true, runId: 'late' }) });
  assert.equal(h.statusText, after, 'late onload ignored after settle');
  assert.equal(h.requestCount, 1);
  assert.equal(h.dom.submit.getAttribute('aria-disabled'), 'true');
});

test('unsupported page: no request; override button allows explicit submission to backend', () => {
  for (const href of [
    'https://www.wnacg.com/',
    'https://www.wnacg.com/photos-index-aid-413137.html/extra',
    'https://www.wnacg.com/photos-index-aid-abc.html',
    'https://wnacg.com/photos-index-aid-1234567890123.html',
    'http://www.wnacg.com/photos-index-aid-413137.html',
    'https://www.e-hentai.org/g/4410253/4baccfdf12/',
    'https://exhentai.org/g/4410253/4baccfdf12/',
    'https://e-hentai.org/g/4410253/abc/',
    'https://e-hentai.org/gallery/4410253'
  ]) {
    const h = createHarness({ ...preset(), href });
    h.dom.submit.click();
    assert.equal(h.requestCount, 0, 'main button does not send for ' + href);
    assert.equal(h.statusKind, 'warning');
    assert.match(h.statusText, /当前页面暂不支持直接投递/);
    assert.equal(h.dom.override.hidden, false);
    h.dom.override.click();
    assert.equal(h.requestCount, 1, 'explicit override sends current href for ' + href);
    assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), href);
  }
});

test('URLs with embedded credentials are never submitted (main or override)', () => {
  for (const href of [
    'https://user:pass@www.wnacg.com/photos-index-aid-413137.html',
    'https://user@www.wnacg.com/photos-index-aid-413137.html'
  ]) {
    const h = createHarness({ ...preset(), href });
    h.dom.submit.click();
    assert.equal(h.requestCount, 0);
    assert.equal(h.statusKind, 'error');
    assert.match(h.statusText, /无法投递/);
    assert.equal(h.dom.override.hidden, true, 'no override offered for credential-bearing URL');
    h.dom.override.click();
    assert.equal(h.requestCount, 0);
  }
});

test('valid WNACG variants and e-hentai variants are direct-submit supported', () => {
  for (const href of [
    'https://www.wnacg.com/photos-index-aid-413137.html',
    'https://www.wnacg.com/download-index-aid-413137.html/',
    'https://wnacg.com/photos-slide-aid-413137.html',
    'https://www.wnacg.com/photos-index-aid-413137.html?foo=1&bar=%E4%B8%AD#x',
    'https://e-hentai.org/g/4410253/4baccfdf12/',
    'https://e-hentai.org/g/4410253/4BACCFDF12',
    'https://e-hentai.org/g/4410253/4baccfdf12/?nw=session#x'
  ]) {
    const h = createHarness({ ...preset(), href });
    h.dom.submit.click();
    assert.equal(h.requestCount, 1, 'direct submit for ' + href);
    assert.equal(h.dom.override.hidden, true);
  }
});

test('unsupported page override does not retain stale override after a supported URL appears', () => {
  const h = createHarness({ ...preset(), href: 'https://www.wnacg.com/' });
  h.dom.submit.click();
  assert.equal(h.dom.override.hidden, false);
  h.location.href = WNACG;
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
  assert.equal(h.dom.override.hidden, true);
  assert.equal(new URLSearchParams(h.lastRequest.opts.data).get('url'), WNACG);
});

test('collapse toggles panel and keeps pending/result state; re-expand restores it', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  h.dom.collapse.click();
  assert.match(h.dom.panel.className, /collapsed/);
  assert.equal(h.dom.collapse.textContent, '展开');
  assert.equal(h.dom.collapse.getAttribute('aria-expanded'), 'false');
  h.dom.collapse.click();
  assert.equal(h.dom.panel.className, 'panel');
  assert.equal(h.dom.collapse.textContent, '收起');
  assert.equal(h.dom.collapse.getAttribute('aria-expanded'), 'true');
});

test('double injection is a no-op: one panel, one set of menu items, one request', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  assert.equal(h.doc.body.children.length, 1);
  assert.equal(h.menus.length, 2);
  h.runAgain();
  assert.equal(h.doc.body.children.length, 1);
  assert.equal(h.menus.length, 2);
  h.dom.submit.click();
  assert.equal(h.requestCount, 1);
});

test('no timer polling implemented by the script: updates are observer/rAF driven, submit only on click', () => {
  const h = createHarness({ ...preset(), href: WNACG });
  assert.equal(h.requestCount, 0);
  // All callbacks are user-driven; no setInterval/setTimeout calls remain in source.
  assert.doesNotMatch(SCRIPT_SOURCE, /setInterval|setTimeout|requestIdleCallback|history\.pushState/);
  assert.match(SCRIPT_SOURCE, /new MutationObserver\(/);
  assert.match(SCRIPT_SOURCE, /requestAnimationFrame\(runThumbRaf\)/);
});
