// Local, headless-Chrome UI smoke test for whc.user.js.
// - Uses a throwaway Chrome profile under os.tmpdir() (never the user's profile).
// - Opens https://www.wnacg.com/... in a real browser tab, but *intercepts and
//   fulfills* the document via CDP Fetch; no network request leaves the machine.
// - Defines mock GM_* functions in the page BEFORE the userscript runs.
// - Never touches the real WHC endpoint, real token file, or Tampermonkey.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const USERSCRIPT = path.resolve(HERE, '../whc.user.js');
const EVIDENCE_DIR = path.resolve(HERE, '../evidence');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SOURCE_URL = 'https://www.wnacg.com/photos-index-aid-413137.html?from=smoke&q=%E4%B8%AD%E6%96%87#panel';
const FAKE_TOKEN = 'browser-smoke-synthetic-token_NOT_REAL';
const FAKE_ENDPOINT = 'https://da.c.gatepro.cn/whc/' + FAKE_TOKEN;
const RUN_ID = 'whc-smoke-run-0001';
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const html = [
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<title>WHC 用户脚本 · 本地界面冒烟（mock）</title>',
  '<style>',
  'html,body{margin:0;padding:0}',
  'body{min-height:100vh;background:linear-gradient(160deg,#eef2f7,#fbf7ef 60%,#e8f1ef);color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}',
  '.mockbar{background:#111827;color:#f8fafc;padding:8px 24px;font-size:12px;letter-spacing:.02em}',
  'main{max-width:820px;margin:0 auto;padding:36px 24px 260px}',
  'h1{font-size:26px;margin:0 0 6px}',
  '.sub{color:#64748b;font-size:14px;margin:0 0 24px}',
  '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:14px}',
  '.card{background:#fff;border:1px solid #dbe2ea;border-radius:10px;padding:12px;box-shadow:0 1px 2px rgba(15,23,42,.06)}',
  '.cover{height:110px;border-radius:6px;background:repeating-linear-gradient(45deg,#dbeafe,#dbeafe 12px,#eff6ff 12px,#eff6ff 24px)}',
  '.cap{margin-top:8px;font-size:12px;color:#475569}',
  '.fixture-note{margin-top:26px;font-size:12px;color:#94a3b8}',
  '</style></head><body>',
  '<div class="mockbar">本地 mock 页面 · 仅用于用户脚本界面冒烟测试 · 不是真实 WNACG 页面，未访问真实站点</div>',
  '<main><h1>图库页面示例</h1><p class="sub">来源页面地址：' + SOURCE_URL + '</p>',
  '<div class="grid">',
  arr(8).map((i) => '<div class="card"><div class="cover"></div><div class="cap">示例卡片 ' + (i + 1) + '</div></div>').join(''),
  '</div><p class="fixture-note">页面内容由本地测试 fixture 提供；右下角面板来自 whc.user.js。</p></main></body></html>'
].join('');

function arr(n) { return Array.from({ length: n }, (_, i) => i); }

const harness = [
  '(() => {',
  '  const STORE_KEY = "__whc_browser_smoke_store__";',
  '  let store = {};',
  '  try { store = JSON.parse(sessionStorage.getItem(STORE_KEY) || "{}"); } catch (e) { store = {}; }',
  '  window.GM_getValue = (k, f) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : f);',
  '  window.GM_setValue = (k, v) => { store[k] = v; sessionStorage.setItem(STORE_KEY, JSON.stringify(store)); };',
  '  window.GM_deleteValue = (k) => { delete store[k]; sessionStorage.setItem(STORE_KEY, JSON.stringify(store)); };',
  '  window.GM_registerMenuCommand = (label, fn) => { (window.__whcSmokeMenus ||= []).push({ label, callable: typeof fn === "function" }); };',
  '  window.__whcSmokeRequests = [];',
  '  window.GM_xmlhttpRequest = (opts) => {',
  '    window.__whcSmokeRequests.push({ method: opts.method, url: opts.url, headers: opts.headers, data: opts.data, timeout: opts.timeout, anonymous: opts.anonymous });',
  '    setTimeout(() => opts.onload({ status: 202, responseText: JSON.stringify({ ok: true, status: "queued", runId: "' + RUN_ID + '", message: "queued" }) }), 2500);',
  '    return { abort() {} };',
  '  };',
  '  // TEST-ONLY instrumentation: capture the closed shadow root so the smoke test can click it.',
  '  const origAttach = Element.prototype.attachShadow;',
  '  Element.prototype.attachShadow = function (init) { const sr = origAttach.call(this, init); (window.__whcSmokeShadows ||= []).push(sr); window.__whcSmokeShadow = sr; return sr; };',
  '  window.GM_getValue("whc.endpointUrl", "");',
  '  window.GM_setValue("whc.endpointUrl", "' + FAKE_ENDPOINT + '");',
  '})();'
].join('\n');

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message + ' ' + JSON.stringify(msg.error.data || '')));
        else p.resolve(msg.result || {});
      } else if (msg.method) {
        const fns = this.handlers.get(msg.method + '|' + (msg.sessionId || '')) || [];
        for (const fn of fns) fn(msg.params || {});
      }
    });
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (e) => reject(new Error('CDP WebSocket error')));
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.nextId;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
  on(method, sessionId, fn) {
    const key = method + '|' + (sessionId || '');
    if (!this.handlers.has(key)) this.handlers.set(key, []);
    this.handlers.get(key).push(fn);
  }
  once(method, sessionId) {
    return new Promise((resolve) => {
      const key = method + '|' + (sessionId || '');
      const list = this.handlers.get(key) || [];
      const fn = (p) => {
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
        resolve(p);
      };
      this.on(method, sessionId, fn);
    });
  }
}

async function main() {
  if (!fs.existsSync(CHROME)) throw new Error('Chrome not found');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'whc-chrome-profile-'));
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--disable-component-update',
    '--disable-sync', '--metrics-recording-only', '--mute-audio',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
  ];
  const chrome = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  process.on('exit', () => { try { chrome.kill('SIGKILL'); } catch {} });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome DevTools start timeout: ' + buf.slice(-500))), 15000);
    chrome.stderr.on('data', (chunk) => {
      buf += chunk.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    chrome.on('exit', (code) => { if (code) reject(new Error('Chrome exited early: ' + code)); });
  });

  const cdp = new CDP(wsUrl);
  await cdp.open();
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params = {}) => cdp.send(method, params, sessionId);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 760, deviceScaleFactor: 2, mobile: false });

  const seenUrls = [];
  const sourceBase = SOURCE_URL.split('#')[0];
  cdp.on('Fetch.requestPaused', sessionId, (p) => {
    seenUrls.push(p.request.url);
    if (p.request.url.split('#')[0] === sourceBase) {
      const body = Buffer.from(html, 'utf8').toString('base64');
      send('Fetch.fulfillRequest', {
        requestId: p.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
        body
      }).catch(() => {});
    } else {
      send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    }
  });
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });

  await send('Page.addScriptToEvaluateOnNewDocument', { source: harness });
  cdp.on('Runtime.exceptionThrown', sessionId, (p) => console.log('PAGE_EXCEPTION', JSON.stringify(p.exceptionDetails && p.exceptionDetails.text)));
  const loadDone = cdp.once('Page.loadEventFired', sessionId);
  const nav = await send('Page.navigate', { url: SOURCE_URL });
  if (nav.errorText) throw new Error('Navigation error: ' + nav.errorText);
  await loadDone;
  // On a real Tampermonkey install the manager injects whc.user.js. Here we
  // invoke the exact same file with Runtime.evaluate after the DOM is ready.
  await send('Runtime.evaluate', { expression: fs.readFileSync(USERSCRIPT, 'utf8') });
  await delay(150);

  const evalResult = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('page eval failed: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const screenshot = async (name) => {
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(EVIDENCE_DIR, name);
    fs.writeFileSync(out, Buffer.from(res.data, 'base64'));
    return out;
  };

  await evalResult('window.__whcSmokePanelShadow = (window.__whcSmokeShadows || []).find((sr) => sr.querySelector && sr.querySelector(".submit")) || window.__whcSmokeShadow; true');
  const state0 = await evalResult('({ href: location.href, title: document.title, requests: window.__whcSmokeRequests.length, menus: window.__whcSmokeMenus, root: !!document.getElementById("whc-userscript-root-3f7c9a") })');
  console.log('STATE0', JSON.stringify(state0));
  const shotInitial = await screenshot('ui-initial-1120x760.png');

  // TEST-ONLY: the smoke harness captured the closed shadow root before the
  // userscript ran. Trigger the same click handler a user click would trigger.
  console.log('UI BEFORE', JSON.stringify(await evalResult('window.__whcSmokePanelShadow.querySelector(".status").textContent')));
  await evalResult('window.__whcSmokePanelShadow.querySelector(".submit").click(); true');
  await delay(150);
  console.log('UI PENDING', await evalResult('JSON.stringify({ label: window.__whcSmokePanelShadow.querySelector(".submit").textContent, disabled: window.__whcSmokePanelShadow.querySelector(".submit").disabled, status: window.__whcSmokePanelShadow.querySelector(".status").textContent })'));
  const shotPending = await screenshot('ui-pending-1120x760.png');
  await delay(3000);
  const shotSuccess = await screenshot('ui-success-1120x760.png');
  console.log('UI AFTER', JSON.stringify(await evalResult('window.__whcSmokePanelShadow.querySelector(".status").textContent')));

  const state1 = await evalResult('({ href: location.href, requests: window.__whcSmokeRequests, activeTag: document.activeElement ? document.activeElement.tagName : null })');

  // Basic assertions: exactly one mock request, same-origin form mapping, no
  // real network request ever left the machine.
  const only = state1.requests[0];
  if (state0.requests !== 0) throw new Error('request happened before click');
  if (state1.requests.length !== 1) throw new Error('expected exactly 1 mock request, got ' + state1.requests.length);
  if (only.method !== 'POST') throw new Error('wrong method');
  if (only.url !== FAKE_ENDPOINT) throw new Error('wrong endpoint');
  if (only.headers['Content-Type'] !== 'application/x-www-form-urlencoded;charset=UTF-8') throw new Error('wrong content-type');
  const parsedForm = new URLSearchParams(only.data);
  if ([...parsedForm.keys()].join(',') !== 'url') throw new Error('form keys: ' + [...parsedForm.keys()]);
  if (parsedForm.get('url') !== SOURCE_URL) throw new Error('url field mismatch');
  if (only.headers.Authorization) throw new Error('unexpected auth header');
  if (seenUrls.some((u) => u.includes('da.c.gatepro.cn'))) throw new Error('a real network request to gateway occurred');
  const httpSeen = seenUrls.filter((u) => /^https?:/i.test(u));
  const allowedSeen = new Set([sourceBase, 'https://www.wnacg.com/favicon.ico']);
  if (httpSeen.some((u) => !allowedSeen.has(u.split('#')[0]))) throw new Error('unexpected off-page URL seen: ' + seenUrls.join(', '));

  fs.writeFileSync(path.join(EVIDENCE_DIR, 'browser-smoke.json'), JSON.stringify({
    note: 'Headless Chrome with throwaway profile; document intercepted locally; GM_* API mocked; no real network page load; synthetic endpoint only.',
    chromeVersion: 'spawned local Chrome',
    sourceUrl: SOURCE_URL,
    interceptedUrls: seenUrls,
    beforeClick: state0,
    afterClick: state1,
    screenshots: [shotInitial, shotPending, shotSuccess].map((p) => path.basename(p))
  }, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, screenshots: [shotInitial, shotPending, shotSuccess].map((p) => path.basename(p)), mockRequests: state1.requests.length, interceptedUrls: seenUrls }, null, 2));

  await cdp.send('Browser.close').catch(() => {});
  await delay(200);
  try { chrome.kill('SIGKILL'); } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}

main().catch((err) => {
  console.error('BROWSER SMOKE FAILED:', err.stack || err);
  process.exit(1);
});
