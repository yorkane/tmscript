// v1.1.0 thumbnail overlay smoke test: throwaway headless Chrome profile,
// local fixture served via CDP Fetch interception, mock GM_* APIs, synthetic token.
// Never touches the user's profile, the real WHC endpoint or the network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const USERSCRIPT = path.resolve(HERE, '../whc.user.js');
const EVIDENCE = path.resolve(HERE, '../evidence');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAGE = 'https://www.wnacg.com/albums.html?fixture=thumbs';
const FAKE_TOKEN = 'browser-smoke-synthetic-token_NOT_REAL';
const FAKE_ENDPOINT = 'https://da.c.gatepro.cn/whc/' + FAKE_TOKEN;
const syntheticImage = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='227'%3E%3Crect width='180' height='227' fill='%23bfdbfe'/%3E%3Ctext x='90' y='120' text-anchor='middle' font-size='20' fill='%231e3a8a'%3EFIXTURE%3C/text%3E%3C/svg%3E";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const cards = Array.from({ length: 20 }, (_, i) => {
  const aid = 410000 + i;
  const href = '/photos-index-aid-' + aid + '.html?from=list&i=' + i + '#item-' + i;
  return '<li class="gallary_item"><div class="pic_box cate-10">' +
    '<a class="pic" href="' + href + '" title="fixture gallery ' + i + '">' +
    '<img src="' + syntheticImage + '" alt="fixture gallery ' + i + '" width="180" height="227">' +
    '</a><div class="info"><div class="title"><a class="title-link" href="/photos-index-aid-' + aid + '.html">文字标题 ' + i + '</a></div></div>' +
  '</div></li>';
}).join('');

const bgHref = '/download-index-aid-88001.html?bg=1#cover';
const html = [
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<title>WHC v1.1.0 thumbnail overlay fixture</title>',
  '<style>',
  'html,body{margin:0;padding:0}body{font-family:-apple-system,"PingFang SC",sans-serif;background:#f8fafc}',
  '.mockbar{background:#111827;color:#f8fafc;padding:8px 24px;font-size:12px}',
  'main{max-width:1040px;margin:0 auto;padding:18px 24px 200px}',
  'h1{font-size:20px;margin:6px 0 4px}.sub{color:#64748b;font-size:12px;margin:0 0 14px}',
  'ul{gap:14px;margin:0 0 24px;padding:0;display:flex;flex-wrap:wrap}',
  'li.gallary_item{list-style:none;width:188px}',
  '.pic_box{position:relative;margin-bottom:10px}',
  '.pic_box a.pic{display:inline;line-height:14px;font-size:14px;color:#1f2937;text-decoration:none}',
  '.pic_box img{vertical-align:bottom;width:180px;height:227px;border-radius:10px;background:#dbeafe}',
  '.info .title-link{font-size:12px;color:#334155;text-decoration:none}',
  '.bg-card{display:inline-block;width:180px;height:227px;text-decoration:none}',
  '.bg-cover{display:block;width:180px;height:227px;background-image:url("' + syntheticImage + '");border-radius:10px}',
  '.notes{padding:16px;background:#fff;border:1px solid #cbd5e1;font-size:12px;line-height:1.6}',
  '</style></head><body>',
  '<div class="mockbar">本地 fixture（非真实 WNACG 页面）· 未访问真实网关 · mock GM_*</div>',
  '<main><h1>图库列表 · 缩略图投递按钮 fixture</h1><p class="sub">20 张图片缩略图链接 + 20 个同作品纯文字标题链接；另有一张 literal CSS background-image 封面链接。</p>',
  '<ul class="gallery">' + cards + '</ul>',
  '<div class="notes"><p>background-image 链接（没有 &lt;img&gt;）：</p><a class="bg-card" href="' + bgHref + '"><span class="bg-cover"></span></a></div>',
  '</main></body></html>'
].join('');

const harness = [
  '(function(){',
  '  const K="__whc_thumb_smoke_store__"; let store={};',
  '  try{store=JSON.parse(sessionStorage.getItem(K)||"{}");}catch(e){store={};}',
  '  window.GM_getValue=(k,f)=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:f;',
  '  window.GM_setValue=(k,v)=>{store[k]=v;sessionStorage.setItem(K,JSON.stringify(store));};',
  '  window.GM_deleteValue=(k)=>{delete store[k];sessionStorage.setItem(K,JSON.stringify(store));};',
  '  window.GM_registerMenuCommand=()=>{};',
  '  window.__whcSmokeRequests=[];',
  '  window.GM_xmlhttpRequest=(opts)=>{',
  '    window.__whcSmokeRequests.push({method:opts.method,url:opts.url,headers:opts.headers,data:opts.data,timeout:opts.timeout,anonymous:opts.anonymous});',
  '    setTimeout(()=>opts.onload({status:202,responseText:JSON.stringify({ok:true,status:"queued",runId:"thumb-smoke-run-1",message:"queued"})}),400);',
  '    return {abort(){}};',
  '  };',
  '  window.__whcSmokeRoots=[];',
  '  const orig=Element.prototype.attachShadow;',
  '  Element.prototype.attachShadow=function(init){const sr=orig.call(this,init);window.__whcSmokeRoots.push(sr);return sr;};',
  '  window.GM_setValue("whc.endpointUrl", "' + FAKE_ENDPOINT + '");',
  '})();'
].join('\n');

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.next = 0; this.pending = new Map(); this.handlers = new Map();
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result || {});
      } else if (m.method) {
        for (const fn of this.handlers.get(m.method + '|' + (m.sessionId || '')) || []) fn(m.params || {});
      }
    });
  }
  open() { return new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', () => rej(new Error('ws error'))); }); }
  send(method, params = {}, sessionId) {
    const id = ++this.next; const p = { id, method, params }; if (sessionId) p.sessionId = sessionId;
    return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify(p)); });
  }
  on(method, sessionId, fn) {
    const k = method + '|' + (sessionId || ''); if (!this.handlers.has(k)) this.handlers.set(k, []); this.handlers.get(k).push(fn);
  }
  once(method, sessionId) {
    return new Promise((res) => {
      const k = method + '|' + (sessionId || ''); const list = this.handlers.get(k) || [];
      const fn = (p) => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); res(p); };
      this.on(method, sessionId, fn);
    });
  }
}

async function main() {
  if (!fs.existsSync(CHROME)) throw new Error('Chrome not found');
  fs.mkdirSync(EVIDENCE, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'whc-thumb-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--disable-component-update', '--disable-sync',
    '--metrics-recording-only', '--mute-audio', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  process.on('exit', () => { try { chrome.kill('SIGKILL'); } catch {} });
  const ws = await new Promise((res, rej) => {
    let buf = ''; const t = setTimeout(() => rej(new Error('Chrome start timeout: ' + buf.slice(-400))), 15000);
    chrome.stderr.on('data', (c) => { buf += c.toString(); const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(t); res(m[1]); } });
    chrome.on('exit', (code) => { if (code) rej(new Error('Chrome exited ' + code)); });
  });
  const cdp = new CDP(ws); await cdp.open();
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p = {}) => cdp.send(m, p, sessionId);
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 760, deviceScaleFactor: 2, mobile: false });
  const seen = [];
  cdp.on('Fetch.requestPaused', sessionId, (p) => {
    seen.push(p.request.url);
    if (p.request.url.split('#')[0] === PAGE) {
      send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
        body: Buffer.from(html, 'utf8').toString('base64') }).catch(() => {});
    } else { send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {}); }
  });
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: harness });
  const loaded = cdp.once('Page.loadEventFired', sessionId);
  await send('Page.navigate', { url: PAGE });
  await loaded;
  await send('Runtime.evaluate', { expression: fs.readFileSync(USERSCRIPT, 'utf8') });
  await delay(250);
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(EVIDENCE, name); fs.writeFileSync(out, Buffer.from(r.data, 'base64')); return out;
  };
  const inspectExpr = `(() => {
    const roots = window.__whcSmokeRoots;
    const thr = roots.find((r) => r.host && r.host.id === 'whc-userscript-thumbs-8e4b2d');
    const panel = roots.find((r) => r.host && r.host.id === 'whc-userscript-root-3f7c9a');
    const buttons = thr ? [...thr.querySelectorAll('.thumb-button')] : [];
    const anchors = [...document.querySelectorAll('a[href]')];
    const imgs = [...document.querySelectorAll('img')];
    const first = document.querySelector('a.pic');
    return {
      thrButtons: buttons.length, visibleButtons: buttons.filter((b) => !b.hidden).length,
      labels: buttons.filter((b) => !b.hidden).map((b) => b.textContent).slice(0, 4),
      anchorRects: anchors.slice(0, 2).map((a) => { const r = a.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
      imgRects: imgs.slice(0, 1).map((i) => { const r = i.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
      linkCount: anchors.length, imgCount: imgs.length,
      firstHref: first && first.href,
      scrollHeight: document.documentElement.scrollHeight, scrollY: scrollY,
      requests: window.__whcSmokeRequests.length,
      thumbsPointer: thr ? getComputedStyle(thr.host).pointerEvents : null,
      buttonPointer: buttons[0] ? getComputedStyle(buttons[0]).pointerEvents : null,
      hrefNow: location.href,
      panelStatus: panel ? panel.querySelector('.status').textContent : null,
      shadowHostUnderPoint: (document.elementFromPoint(1100, 400) || {}).id || (document.elementFromPoint(1100, 400) || {}).tagName
    };
  })()`;
  const before = await ev(inspectExpr);
  console.log('BEFORE', JSON.stringify(before));
  const shot1 = await shot('thumbs-initial-1120x760.png');
  if (before.thrButtons !== 21) throw new Error('expected 21 buttons (20 img + 1 bg), got ' + before.thrButtons);
  if (before.requests !== 0) throw new Error('no request should happen before click');
  if (before.linkCount !== 41) throw new Error('fixture should have 41 anchors, got ' + before.linkCount);
  if (before.anchorRects[0][1] >= 48) throw new Error('fixture anchor height should be inline (not significant), got ' + before.anchorRects[0]);
  if (before.imgRects[0][0] < 100) throw new Error('img should be large');
  if (before.thumbsPointer !== 'none') throw new Error('overlay host must be pointer-events:none');
  if (before.buttonPointer !== 'auto') throw new Error('thumbnail button must be pointer-events:auto');
  if (before.shadowHostUnderPoint === 'whc-userscript-thumbs-8e4b2d') throw new Error('overlay intercepts blank area clicks');
  // Click the first thumbnail button through CDP mouse input at its real rendered position.
  const center = await ev("(() => { const b=[...window.__whcSmokeRoots.find(r=>r.host.id==='whc-userscript-thumbs-8e4b2d').querySelectorAll('.thumb-button')].find(b=>!b.hidden); const r=b.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]; })()");
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: center[0], y: center[1], button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: center[0], y: center[1], button: 'left', clickCount: 1 });
  await delay(80);
  const pending = await ev(inspectExpr);
  console.log('PENDING', JSON.stringify(pending));
  if (pending.requests !== 1) throw new Error('clicking a thumbnail button should make exactly one request, got ' + pending.requests);
  const shot2 = await shot('thumbs-pending-1120x760.png');
  if (pending.hrefNow !== PAGE) throw new Error('click navigated away: ' + pending.hrefNow);
  const req = await ev('window.__whcSmokeRequests[0]');
  if (req.method !== 'POST' || req.url !== FAKE_ENDPOINT) throw new Error('wrong request target');
  if (req.headers['Content-Type'] !== 'application/x-www-form-urlencoded;charset=UTF-8') throw new Error('wrong content type');
  if ([...new URLSearchParams(req.data).keys()].join(',') !== 'url') throw new Error('wrong form keys: ' + req.data);
  if (new URLSearchParams(req.data).get('url') !== before.firstHref) throw new Error('posted url differs from anchor.href');
  if (!req.data.includes('%23item-0')) throw new Error('fragment should be percent-encoded in the form body');
  await delay(700);
  const after = await ev(inspectExpr);
  console.log('AFTER', JSON.stringify(after));
  if (!after.panelStatus.includes('runId: thumb-smoke-run-1')) throw new Error('runId not shown: ' + after.panelStatus);
  const shot3 = await shot('thumbs-success-1120x760.png');
  // Scroll to the bottom without any DOM mutation: bottom thumbnail buttons must appear.
  await ev('window.scrollTo(0, document.documentElement.scrollHeight)');
  await delay(150);
  const bottom = await ev(inspectExpr);
  console.log('BOTTOM', JSON.stringify(bottom));
  if (bottom.visibleButtons < 1) throw new Error('no thumbnails visible after scrolling to the bottom');
  const shot4 = await shot('thumbs-scrolled-1120x760.png');
  if (seen.some((u) => /da\.c\.gatepro\.cn/.test(u))) throw new Error('real gateway network request seen: ' + JSON.stringify(seen));
  fs.writeFileSync(path.join(EVIDENCE, 'browser-thumb-smoke.json'), JSON.stringify({
    note: 'Headless Chrome throwaway profile; local fixture via CDP Fetch; mock GM_*; synthetic token; no real network requests.',
    chromeVersion: (await send('Browser.getVersion')).product, sourceUrl: PAGE,
    beforeClick: before, pending, after, bottom, request: req, screenshots: [shot1, shot2, shot3, shot4].map((p) => path.basename(p)), interceptedUrls: seen
  }, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, buttons: before.thrButtons, visibleBefore: before.visibleButtons, visibleBottom: bottom.visibleButtons, screenshot: [shot1, shot2, shot3, shot4].map((p) => path.basename(p)) }));
  await cdp.send('Browser.close').catch(() => {}); await delay(200);
  try { chrome.kill('SIGKILL'); } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
main().catch((err) => { console.error('THUMB SMOKE FAILED:', err.stack || err); process.exit(1); });
