// Read-only live WNACG check: anonymous headless Chrome + throwaway profile.
// No login, no cookie reuse, no challenge bypass. GM_* APIs are mocked and the
// synthetic endpoint token is NOT real; any network request to the gateway is
// recorded and asserted absent. Never submits a real download.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const USERSCRIPT = path.resolve(HERE, '../whc.user.js');
const EVIDENCE = path.resolve(HERE, '../evidence');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAGE = 'https://www.wnacg.com/albums.html';
const FAKE_ENDPOINT = 'https://da.c.gatepro.cn/whc/browser-smoke-synthetic-token_NOT_REAL';
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const harness = [
  '(function(){',
  '  let store={"whc.endpointUrl":"' + FAKE_ENDPOINT + '"};',
  '  window.GM_getValue=(k,f)=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:f;',
  '  window.GM_setValue=(k,v)=>{store[k]=v;};',
  '  window.GM_deleteValue=(k)=>{delete store[k];};',
  '  window.GM_registerMenuCommand=()=>{};',
  '  window.__whcLiveRequests=[];',
  '  window.GM_xmlhttpRequest=(opts)=>{',
  '    window.__whcLiveRequests.push({method:opts.method,url:opts.url,headers:opts.headers,data:opts.data,timeout:opts.timeout,anonymous:opts.anonymous});',
  '    setTimeout(()=>opts.onload({status:202,responseText:JSON.stringify({ok:true,status:"queued",runId:"live-readonly-mock-run",message:"queued"})}),250);',
  '    return {abort(){}};',
  '  };',
  '  window.__whcLiveRoots=[];',
  '  const orig=Element.prototype.attachShadow;',
  '  Element.prototype.attachShadow=function(init){const sr=orig.call(this,init);window.__whcLiveRoots.push(sr);return sr;};',
  '})();'
].join('\n');
class CDP {
  constructor(url){this.ws=new WebSocket(url);this.next=0;this.pending=new Map();this.handlers=new Map();
    this.ws.addEventListener('message',(ev)=>{const m=JSON.parse(ev.data);if(m.id){const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result||{});}else if(m.method){for(const fn of this.handlers.get(m.method+'|'+(m.sessionId||''))||[])fn(m.params||{});}});}
  open(){return new Promise((res,rej)=>{this.ws.addEventListener('open',()=>res());this.ws.addEventListener('error',()=>rej(new Error('ws error')));});}
  send(method,params={},sessionId){const id=++this.next;const p={id,method,params};if(sessionId)p.sessionId=sessionId;return new Promise((res,rej)=>{this.pending.set(id,{resolve:res,reject:rej});this.ws.send(JSON.stringify(p));});}
  on(method,sessionId,fn){const k=method+'|'+(sessionId||'');if(!this.handlers.has(k))this.handlers.set(k,[]);this.handlers.get(k).push(fn);}
  once(method,sessionId){return new Promise((res)=>{const list=this.handlers.get(method+'|'+(sessionId||''))||[];const fn=(p)=>{const i=list.indexOf(fn);if(i>=0)list.splice(i,1);res(p);};this.on(method,sessionId,fn);});}
}
async function main(){
  if(!fs.existsSync(CHROME)) throw new Error('Chrome not found');
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'whc-live-readonly-'));
  const chrome=spawn(CHROME,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-sync','--mute-audio','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
  process.on('exit',()=>{try{chrome.kill('SIGKILL');}catch{}});
  const ws=await new Promise((res,rej)=>{let buf='';const t=setTimeout(()=>rej(new Error('Chrome start timeout: '+buf.slice(-300))),15000);chrome.stderr.on('data',(c)=>{buf+=c.toString();const m=/DevTools listening on (ws:\/\/\S+)/.exec(buf);if(m){clearTimeout(t);res(m[1]);}});chrome.on('exit',(code)=>{if(code)rej(new Error('Chrome exited '+code));});});
  const cdp=new CDP(ws); await cdp.open();
  const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});
  const send=(m,p={})=>cdp.send(m,p,sessionId);
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const seenHttp=[];
  cdp.on('Network.requestWillBeSent',sessionId,(p)=>{const u=p.request&&p.request.url||'';if(/^https?:/.test(u))seenHttp.push(u);});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:harness});
  const loaded=cdp.once('Page.loadEventFired',sessionId);
  await send('Page.navigate',{url:PAGE});
  await Promise.race([loaded,delay(30000)]);
  await delay(2500);
  const ev=async(expression)=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const titleAndUrl=await ev('({title:document.title,url:location.href})');
  const pre=await ev('({anchors:document.querySelectorAll("a[href]").length, imgs:document.querySelectorAll("img").length, bodyText:document.body ? document.body.innerText.slice(0,200) : "", roots:window.__whcLiveRoots.length})');
  console.log('PRE', JSON.stringify({titleAndUrl,pre,seenHttpCount:seenHttp.length,seenHttpFirst:seenHttp.slice(0,8)}));
  if(/Just a moment|Attention Required|Verifying/i.test(pre.bodyText||'')){console.log(JSON.stringify({blocked:true,titleAndUrl,bodyText:pre.bodyText}));await cdp.send('Browser.close').catch(()=>{});process.exit(3);}
  await send('Runtime.evaluate',{expression:fs.readFileSync(USERSCRIPT,'utf8')});
  await delay(500);
  const inspect=`(() => {
    const thr=window.__whcLiveRoots.find(r=>r.host&&r.host.id==='whc-userscript-thumbs-8e4b2d');
    const panel=window.__whcLiveRoots.find(r=>r.host&&r.host.id==='whc-userscript-root-3f7c9a');
    const buttons=thr?[...thr.querySelectorAll('.thumb-button')]:[];
    const anchors=[...document.querySelectorAll('a[href]')].filter(a=>a.pathname.indexOf('-aid-')>=0 && a.pathname.indexOf('.html')>=0 && a.href.indexOf('wnacg.com')>=0);
    const images=anchors.map(a=>a.querySelector('img')).filter(Boolean);
    const imgs=images.map(i=>i.getBoundingClientRect());
    const ar=anchors.slice(0,4).map(a=>{const r=a.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];});
    const firstImg=imgs[0]?[Math.round(imgs[0].width),Math.round(imgs[0].height)]:null;
    const titleAnchors=anchors.filter(a=>!a.querySelector('img'));
    const titleHasButton=titleAnchors.some(a=>buttons.some(b=>b.hidden===false && (()=>{const t=a.getBoundingClientRect(); const br=b.getBoundingClientRect(); return br.left>=t.left-2&&br.right<=t.right+2&&br.top>=t.top-2&&br.bottom<=t.bottom+2;})()));
    const bgCount=[...new Set([...document.querySelectorAll('*')].map(e=>getComputedStyle(e).backgroundImage).filter(x=>x&&x!=='none'&&x.includes('url(')))].length;
    return {title:document.title,url:location.href,anchors:document.querySelectorAll('a[href]').length,albumAnchors:anchors.length,imageAnchors:images.length,titleAnchors:titleAnchors.length,thrButtons:buttons.length,visibleButtons:buttons.filter(b=>!b.hidden).length,labels:buttons.filter(b=>!b.hidden).map(b=>b.textContent).slice(0,3),anchorRects:ar,firstImgRect:firstImg,scrollHeight:document.documentElement.scrollHeight,scrollY:scrollY,backgroundsWithUrl:bgCount,requests:window.__whcLiveRequests.length,titleHasButton};
  })()`;
  const before=await ev(inspect);
  console.log('LIVE_BEFORE', JSON.stringify(before));
  fs.writeFileSync(path.join(EVIDENCE,'live-wnacg-readonly.json'),JSON.stringify({note:'Anonymous headless Chrome throwaway profile; real public WNACG list HTML/CSS read only; GM_* mocked; synthetic token; no gateway request sent.',page:PAGE,variant:'albums',before,request:null,after:null},null,2));
  if(before.thrButtons<1){console.log('LIVE_RESULT',JSON.stringify({ok:false,reason:'no buttons on live page',state:before,seenHttp:seenHttp.slice(0,20)}));await cdp.send('Browser.close').catch(()=>{});process.exit(4);}
  if(before.requests!==0) throw new Error('mock request before click');
  const center=await ev("(() => { const sr=window.__whcLiveRoots.find(r=>r.host.id==='whc-userscript-thumbs-8e4b2d'); const b=[...sr.querySelectorAll('.thumb-button')].find(b=>!b.hidden); const r=b.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]; })()");
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:center[0],y:center[1],button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:center[0],y:center[1],button:'left',clickCount:1});
  await delay(100);
  const pending=await ev(inspect);
  console.log('LIVE_PENDING', JSON.stringify(pending));
  if(pending.requests!==1) throw new Error('expected 1 mock request, got '+pending.requests);
  const req=await ev('window.__whcLiveRequests[0]');
  console.log('LIVE_REQ', JSON.stringify({...req,data:String(req.data).slice(0,200)}));
  await delay(500);
  const after=await ev(inspect);
  const panelStatus=await ev("(() => { const sr=window.__whcLiveRoots.find(r=>r.host.id==='whc-userscript-root-3f7c9a'); return sr.querySelector('.status').textContent; })()");
  console.log('LIVE_AFTER', JSON.stringify({...after,panelStatus}));
  await ev('window.scrollTo(0, document.documentElement.scrollHeight)'); await delay(250);
  const bottom=await ev(inspect);
  console.log('LIVE_BOTTOM', JSON.stringify(bottom));
  if(seenHttp.some(u=>u.includes('da.c.gatepro.cn'))) throw new Error('unexpected gateway network request');
  const fb=fs.readFileSync(path.join(EVIDENCE,'live-wnacg-readonly.json'),'utf8');
  const out=JSON.parse(fb); out.request=req; out.after={...after,panelStatus}; out.bottom=bottom; out.seenHttpCount=seenHttp.length; out.syntheticOnly=true; out.ok=true;
  fs.writeFileSync(path.join(EVIDENCE,'live-wnacg-readonly.json'),JSON.stringify(out,null,2));
  console.log('LIVE_RESULT',JSON.stringify({ok:true,buttons:before.thrButtons,visibleBefore:before.visibleButtons,visibleBottom:bottom.visibleButtons,requests:pending.requests,runIdShown:panelStatus.includes('live-readonly-mock-run')}));
  await cdp.send('Browser.close').catch(()=>{}); await delay(200); try{chrome.kill('SIGKILL');}catch{} try{fs.rmSync(profile,{recursive:true,force:true});}catch{}
}
main().catch((e)=>{console.error('LIVE READONLY FAILED',e.stack||e);process.exit(1);});
