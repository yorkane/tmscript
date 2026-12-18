// v1.1.1 e-hentai gltc fixture smoke: throwaway headless Chrome, local sanitized
// fixture (real e-h table markup + real g.css hidden hover-preview rules), mock
// GM_* APIs and synthetic token. No network, no real token, no real download.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const USERSCRIPT = path.resolve(HERE, '../whc.user.js');
const FIXTURE = path.resolve(HERE, 'fixtures/ehentai-gltc.html');
const EVIDENCE = path.resolve(HERE, '../evidence');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAGE = 'https://e-hentai.org/';
const FAKE_ENDPOINT = 'https://da.c.gatepro.cn/whc/browser-smoke-synthetic-token_NOT_REAL';
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const harness = [
  '(function(){',
  '  let store={"whc.endpointUrl":"' + FAKE_ENDPOINT + '"};',
  '  window.GM_getValue=(k,f)=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:f;',
  '  window.GM_setValue=(k,v)=>{store[k]=v;};',
  '  window.GM_deleteValue=(k)=>{delete store[k];};',
  '  window.GM_registerMenuCommand=()=>{};',
  '  window.__whcEhRequests=[];',
  '  window.GM_xmlhttpRequest=(opts)=>{',
  '    window.__whcEhRequests.push({method:opts.method,url:opts.url,headers:opts.headers,data:opts.data,timeout:opts.timeout,anonymous:opts.anonymous});',
  '    setTimeout(()=>opts.onload({status:202,responseText:JSON.stringify({ok:true,status:"queued",runId:"eh-smoke-run-1",message:"queued"})}),350);',
  '    return {abort(){}};',
  '  };',
  '  window.__whcEhRoots=[];',
  '  const orig=Element.prototype.attachShadow;',
  '  Element.prototype.attachShadow=function(init){const sr=orig.call(this,init);window.__whcEhRoots.push(sr);return sr;};',
  '})();'
].join('\n');
class CDP {
  constructor(u){this.ws=new WebSocket(u);this.next=0;this.pending=new Map();this.handlers=new Map();
    this.ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id){const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result||{});}else if(m.method){for(const fn of this.handlers.get(m.method+'|'+(m.sessionId||''))||[])fn(m.params||{});}});}
  open(){return new Promise(r=>this.ws.addEventListener('open',()=>r()));}
  send(method,params={},sessionId){const id=++this.next;const p={id,method,params};if(sessionId)p.sessionId=sessionId;return new Promise((res,rej)=>{this.pending.set(id,{resolve:res,reject:rej});this.ws.send(JSON.stringify(p));});}
  on(method,sessionId,fn){const k=method+'|'+(sessionId||'');if(!this.handlers.has(k))this.handlers.set(k,[]);this.handlers.get(k).push(fn);}
  once(method,sessionId){return new Promise(res=>{const list=this.handlers.get(method+'|'+(sessionId||''))||[];const fn=p=>{const i=list.indexOf(fn);if(i>=0)list.splice(i,1);res(p);};this.on(method,sessionId,fn);});}
}
async function main(){
  if(!fs.existsSync(CHROME)) throw new Error('Chrome not found');
  fs.mkdirSync(EVIDENCE,{recursive:true});
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'whc-eh-chrome-'));
  const chrome=spawn(CHROME,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions','--disable-component-update','--disable-sync','--metrics-recording-only','--mute-audio','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
  process.on('exit',()=>{try{chrome.kill('SIGKILL');}catch{}});
  const ws=await new Promise((res,rej)=>{let buf='';const t=setTimeout(()=>rej(new Error('Chrome start timeout '+buf.slice(-300))),15000);chrome.stderr.on('data',c=>{buf+=c;const m=/DevTools listening on (ws:\/\/\S+)/.exec(buf);if(m){clearTimeout(t);res(m[1]);}});chrome.on('exit',code=>{if(code)rej(new Error('Chrome exited '+code));});});
  const cdp=new CDP(ws); await cdp.open();
  const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});
  const send=(m,p={})=>cdp.send(m,p,sessionId);
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  const httpSeen=[];
  cdp.on('Network.requestWillBeSent',sessionId,p=>{const u=(p.request&&p.request.url)||'';if(/^https?:/i.test(u))httpSeen.push(u);});
  const html=fs.readFileSync(FIXTURE,'utf8');
  await send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
  cdp.on('Fetch.requestPaused',sessionId,p=>{
    if(p.request.url.split('#')[0]===PAGE) send('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],body:Buffer.from(html,'utf8').toString('base64')}).catch(()=>{});
    else send('Fetch.failRequest',{requestId:p.requestId,errorReason:'BlockedByClient'}).catch(()=>{});
  });
  await send('Page.addScriptToEvaluateOnNewDocument',{source:harness});
  const loaded=cdp.once('Page.loadEventFired',sessionId);
  await send('Page.navigate',{url:PAGE});
  await Promise.race([loaded,delay(8000)]);
  await delay(300);
  const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const pre=await ev('({tables:document.querySelectorAll("table.itg.gltc").length,thumbs:document.querySelectorAll("table.itg.gltc .glthumb").length, galleryLinks:document.querySelectorAll("td.gl3c.glname a[href]").length, imgs:document.querySelectorAll("img").length, glink:document.querySelector(".glink").textContent, bodyW:document.documentElement.scrollWidth, bodyH:document.documentElement.scrollHeight})');
  console.log('PRE', JSON.stringify(pre));
  if(pre.thumbs!==25||pre.galleryLinks!==25) throw new Error('fixture not loaded / wrong row count '+JSON.stringify(pre));
  await ev(fs.readFileSync(USERSCRIPT,'utf8'));
  await delay(300);
  await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const inspect=`(() => {
    const thr=window.__whcEhRoots.find(r=>r.host&&r.host.id==='whc-userscript-thumbs-8e4b2d');
    const panel=window.__whcEhRoots.find(r=>r.host&&r.host.id==='whc-userscript-root-3f7c9a');
    const buttons=thr?[...thr.querySelectorAll('.thumb-button')]:[];
    const rows=[...document.querySelectorAll('table.itg.gltc tr')].filter(tr=>tr.querySelector('.glthumb'));
    const rect=e=>{const r=e.getBoundingClientRect();return {left:Math.round(r.left),top:Math.round(r.top),right:Math.round(r.right),bottom:Math.round(r.bottom),width:Math.round(r.width),height:Math.round(r.height)};};
    const vis=buttons.filter(b=>!b.hidden);
    const visRects=vis.map(rect);
    let overlaps=0; for(let i=0;i<visRects.length;i++)for(let j=i+1;j<visRects.length;j++){const a=visRects[i],b=visRects[j]; if(a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)overlaps++;}
    const firstRow=rows[0]; const a=firstRow.querySelector('td.gl3c.glname a[href]'); const th=firstRow.querySelector('.glthumb');
    const b0=vis[0]; const br=b0?rect(b0):null; const ar=rect(a);
    const inTitle=br? (br.left>=ar.left && br.right<=ar.right+1 && br.top>=ar.top && br.bottom<=ar.bottom+1) : false;
    const atRight=br? (ar.right-br.right<=12) : false;
    const topEl=br?document.elementFromPoint((br.left+br.right)/2,(br.top+br.bottom)/2):null;
    const glthumbVis=getComputedStyle(th).visibility; const imgVis=getComputedStyle(th.querySelector('img')).visibility;
    return {thumbs:document.querySelectorAll('table.itg.gltc .glthumb').length, rows:rows.length, buttons:buttons.length, visibleButtons:vis.length, labels:vis.slice(0,3).map(b=>b.textContent), firstBtnRect:br, firstTitleRect:ar, firstInTitle:inTitle, firstAtTitleRight:atRight, firstHref:a.href, overlaps, glthumbVisibility:glthumbVis, imgVisibility:imgVis, scrollY:scrollY, scrollHeight:document.documentElement.scrollHeight, requests:(window.__whcEhRequests||[]).length, titleFromPoint:(topEl&&topEl.id)||(topEl&&topEl.tagName), panelStatus:panel?panel.querySelector('.status').textContent:null};
  })()`;
  const before=await ev(inspect);
  console.log('BEFORE', JSON.stringify(before));
  if(before.buttons!==25) throw new Error('expected 25 row buttons, got '+before.buttons);
  if(before.requests!==0) throw new Error('no request before click');
  if(before.overlaps!==0) throw new Error('overlapping visible buttons: '+before.overlaps);
  if(before.glthumbVisibility!=='hidden') throw new Error('expected real glthumb visibility:hidden, got '+before.glthumbVisibility);
  if(!before.firstInTitle) throw new Error('button is not inside its title link rect: '+JSON.stringify([before.firstBtnRect,before.firstTitleRect]));
  if(!before.firstAtTitleRight) throw new Error('button not at title right edge: '+JSON.stringify([before.firstBtnRect,before.firstTitleRect]));
  const shot=async name=>{const r=await send('Page.captureScreenshot',{format:'png'});const p=path.join(EVIDENCE,name);fs.writeFileSync(p,Buffer.from(r.data,'base64'));return p;};
  const s1=await shot('eh-initial-1280x900.png');
  const center=await ev("(() => { const sr=window.__whcEhRoots.find(r=>r.host.id==='whc-userscript-thumbs-8e4b2d'); const b=[...sr.querySelectorAll('.thumb-button')].find(b=>!b.hidden); const r=b.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]; })()");
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:center[0],y:center[1],button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:center[0],y:center[1],button:'left',clickCount:1});
  await delay(80);
  const pending=await ev(inspect);
  console.log('PENDING', JSON.stringify(pending));
  if(pending.requests!==1) throw new Error('expected 1 mock request after click, got '+pending.requests);
  const s2=await shot('eh-pending-1280x900.png');
  const req=await ev('window.__whcEhRequests[0]');
  console.log('REQ', JSON.stringify({...req,data:String(req.data)}));
  if(req.url!==FAKE_ENDPOINT||req.method!=='POST') throw new Error('wrong request');
  const form=new URLSearchParams(req.data);
  if([...form.keys()].join(',')!=='url') throw new Error('wrong keys '+req.data);
  if(form.get('url')!==before.firstHref) throw new Error('wrong target url '+form.get('url')+' expected '+before.firstHref);
  if(req.headers['Content-Type']!=='application/x-www-form-urlencoded;charset=UTF-8') throw new Error('wrong content-type');
  if(req.timeout!==20000||req.anonymous!==true) throw new Error('timeout/anonymous wrong');
  if(pending.panelStatus===before.panelStatus) throw new Error('panel status did not change');
  await delay(500);
  const after=await ev(inspect);
  console.log('AFTER', JSON.stringify(after));
  if(after.labels[0]!=='已受理') throw new Error('expected 已受理 label, got '+after.labels[0]);
  if(!after.panelStatus.includes('eh-smoke-run-1')) throw new Error('runId not in panel');
  const s3=await shot('eh-success-1280x900.png');
  // scroll to bottom: buttons appear on more rows, still one request.
  await ev('window.scrollTo(0, document.documentElement.scrollHeight)'); await delay(250);
  const bottom=await ev(inspect);
  console.log('BOTTOM', JSON.stringify(bottom));
  if(bottom.visibleButtons<1) throw new Error('no visible buttons at bottom');
  const s4=await shot('eh-scrolled-1280x900.png');
  if(bottom.requests!==1) throw new Error('scroll triggered a request');
  // normal title link click: script must not preventDefault; test listener catches it before navigation.
  await ev('window.scrollTo(0,0)'); await delay(150);
  await ev("window.__whcTitleClick=null; document.addEventListener('click', function(e){ if(window.__whcTitleClick===null){ window.__whcTitleClick={preventedBefore:e.defaultPrevented, target:(e.target&&e.target.tagName)||''}; if(!e.defaultPrevented) e.preventDefault(); } }, false); true");
  const titlePoint=await ev("(() => { const a=[...document.querySelectorAll('table.itg.gltc tr')].find(tr=>tr.querySelector('.glthumb')).querySelector('td.gl3c.glname a[href]'); const r=a.getBoundingClientRect(); return [r.left+25, r.top+r.height/2]; })()");
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:titlePoint[0],y:titlePoint[1],button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:titlePoint[0],y:titlePoint[1],button:'left',clickCount:1});
  await delay(200);
  const titleClick=await ev('window.__whcTitleClick');
  console.log('TITLE_CLICK', JSON.stringify(titleClick));
  if(!titleClick||titleClick.preventedBefore!==false) throw new Error('title click was prevented before test listener: '+JSON.stringify(titleClick));
  if(httpSeen.some(u=>u.includes('gatepro'))) throw new Error('network call to gateway');
  const allowed=new Set([PAGE,'https://e-hentai.org/favicon.ico']);
  if(httpSeen.some(u=>!allowed.has(u.split('#')[0]))) throw new Error('unexpected real http requests: '+JSON.stringify(httpSeen.slice(0,5)));
  fs.writeFileSync(path.join(EVIDENCE,'browser-eh-smoke.json'),JSON.stringify({note:'Local sanitized e-h gltc fixture built from anonymous real HTML+g.css; headless Chrome throwaway profile; GM_* mocked; synthetic token; no network.',page:PAGE,fixture:'test/fixtures/ehentai-gltc.html',before,pending,after,bottom,request:{...req,data:String(req.data)},titleClick,httpSeen,screenshots:[s1,s2,s3,s4].map(p=>path.basename(p))},null,2)+'\n');
  console.log(JSON.stringify({ok:true,buttons:before.buttons,visible:before.visibleButtons,visibleBottom:bottom.visibleButtons,requested:form.get('url'),screenshots:[s1,s2,s3,s4].map(p=>path.basename(p))}));
  await cdp.send('Browser.close').catch(()=>{}); await delay(200); try{chrome.kill('SIGKILL');}catch{} try{fs.rmSync(profile,{recursive:true,force:true});}catch{}
}
main().catch(e=>{console.error('EH SMOKE FAILED',e.stack||e);process.exit(1);});
