// ==UserScript==
// @name         WHC 页面投递
// @namespace    local.whc.userscript
// @version      1.1.2
// @description  手动把 WNACG / E-Hentai 当前页面或列表缩略图链接投递到本机 WHC 入口（Dagu），由后台排队下载入库。
// @match        https://www.wnacg.com/*
// @match        https://wnacg.com/*
// @match        https://e-hentai.org/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      da.c.gatepro.cn
// ==/UserScript==

(function () {
  'use strict';

  // This file is self-contained and is installed as-is in Tampermonkey.
  // The WHC entry URL (including its secret path token) is never embedded in
  // this file. The user pastes it once into local Tampermonkey script storage.
  var CFG_KEY = 'whc.endpointUrl';
  var ENDPOINT_BASE = 'https://da.c.gatepro.cn/whc/';
  var ENDPOINT_RE = /^https:\/\/da\.c\.gatepro\.cn\/whc\/([A-Za-z0-9._~-]{1,256})\/?$/;
  var REQUEST_TIMEOUT_MS = 20000;
  var HOST_ID = 'whc-userscript-root-3f7c9a';
  var PANEL_TITLE = 'WHC · 图库投递';
  var PROMPT_TEXT = '设置 WHC 投递地址\n\n请粘贴完整入口 URL（含令牌，形如 https://da.c.gatepro.cn/whc/…）。\n可从 /Users/kate/.whc-ingest-url 复制。\n该地址只保存在 Tampermonkey 的脚本存储中，不要分享给他人。';

  var CSS = [
    ':host {',
    '  all: initial !important;',
    '  position: fixed !important;',
    '  right: 16px !important;',
    '  bottom: 16px !important;',
    '  z-index: 2147483647 !important;',
    '  display: block !important;',
    '  color-scheme: light !important;',
    "  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif !important;",
    '  font-size: 13px !important;',
    '  line-height: 1.45 !important;',
    '  text-align: left !important;',
    '  direction: ltr !important;',
    '}',
    ':host *, :host *::before, :host *::after { box-sizing: border-box !important; }',
    '.panel {',
    '  width: 296px; max-width: calc(100vw - 20px);',
    '  color: #1e293b; background: #ffffff;',
    '  border: 1px solid #94a3b8; border-left: 4px solid #0f766e; border-radius: 10px;',
    '  box-shadow: 0 6px 24px rgba(15, 23, 42, 0.25);',
    '  padding: 10px 12px 10px; font-size: 13px; line-height: 1.45;',
    '}',
    '.header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
    '.heading { font-size: 13px; font-weight: 700; color: #0f766e; letter-spacing: 0.01em; }',
    '.collapse {',
    '  flex: none; margin: 0; padding: 2px 8px; min-height: 24px;',
    '  border: 1px solid #cbd5e1; border-radius: 5px; background: #f8fafc; color: #334155;',
    '  font: inherit; font-size: 11px; line-height: 1.4; cursor: pointer;',
    '}',
    '.body { margin-top: 8px; }',
    '.submit, .override {',
    '  display: block; width: 100%; margin: 0; padding: 8px 12px; min-height: 38px;',
    '  border-radius: 7px; font: inherit; font-weight: 700; line-height: 1.4; cursor: pointer;',
    '}',
    '.submit { border: 1px solid #0f766e; background: #0f766e; color: #ffffff; font-size: 14px; }',
    '.submit:hover:not(:disabled) { background: #115e59; border-color: #115e59; }',
    '.submit:disabled { opacity: 0.7; cursor: progress; }',
    '.override { margin-top: 6px; border: 1px solid #cbd5e1; background: #f8fafc; color: #7c2d12; font-size: 12px; }',
    '.override:hover:not(:disabled) { background: #fef3c7; }',
    '.override:disabled { opacity: 0.6; cursor: progress; }',
    '.status {',
    '  margin-top: 8px; max-height: 156px; overflow-y: auto;',
    '  color: #475569; font-size: 12px; line-height: 1.5;',
    '  white-space: pre-line; overflow-wrap: anywhere; word-break: break-word;',
    '  -webkit-user-select: text; user-select: text;',
    '}',
    ".status[data-kind='success'] { color: #166534; }",
    ".status[data-kind='error'] { color: #b91c1c; }",
    ".status[data-kind='warning'] { color: #92400e; }",
    ".status[data-kind='info'] { color: #475569; }",
    ".status[data-kind='pending'] { color: #1d4ed8; }",
    '.note { margin-top: 6px; color: #64748b; font-size: 11px; line-height: 1.4; }',
    '.panel.collapsed { width: auto; max-width: calc(100vw - 20px); }',
    '.panel.collapsed .body { display: none; }',
    'button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }',
    '[hidden] { display: none !important; }',
    '@media (max-width: 480px) {',
    '  :host { right: 10px !important; bottom: 10px !important; }',
    '  .panel { width: 100%; max-width: 330px; }',
    '  .submit { min-height: 44px; }',
    '}',
    '@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }'
  ].join('\n');

  // Separate closed shadow root for the per-thumbnail buttons. It covers the
  // viewport but is transparent to pointer events: only the small buttons
  // themselves accept clicks.
  var THUMB_CSS = [
    ':host { all: initial !important; position: fixed !important; left: 0 !important; top: 0 !important;',
    '  width: 100vw !important; height: 100vh !important; z-index: 2147483646 !important;',
    '  display: block !important; pointer-events: none !important; color-scheme: light !important; }',
    ':host * { box-sizing: border-box !important; }',
    '.thumb-layer { position: fixed; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }',
    '.thumb-button {',
    '  position: fixed; width: 72px; height: 30px; margin: 0; padding: 0 6px;',
    '  border: 1px solid #0f766e; border-radius: 6px;',
    '  background: #0f766e; color: #ffffff; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.35);',
    '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;',
    '  font-size: 12px; font-weight: 700; line-height: 1.2; letter-spacing: 0.01em;',
    '  cursor: pointer; pointer-events: auto !important;',
    '  display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; overflow: hidden;',
    '}',
    '.thumb-button:hover:not(:disabled) { background: #115e59; border-color: #115e59; }',
    '.thumb-button:disabled { opacity: 0.82; cursor: progress; }',
    '.thumb-button[data-state="pending"] { background: #1d4ed8; border-color: #1d4ed8; }',
    '.thumb-button[data-state="success"] { background: #166534; border-color: #166534; }',
    '.thumb-button[data-state="error"] { background: #b91c1c; border-color: #b91c1c; }',
    '.thumb-button[data-state="warning"] { background: #92400e; border-color: #92400e; }',
    '.thumb-button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }',
    '.thumb-button[hidden] { display: none !important; }',
    '@media (prefers-reduced-motion: reduce) { .thumb-button { transition: none !important; animation: none !important; } }'
  ].join('\n');

  // ---------- URL checks (mirroring the current backend contract) ----------

  function isWebUrl(href) {
    try {
      var u = new URL(href);
      return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password;
    } catch (e) {
      return false;
    }
  }

  // Returns 'wnacg' / 'ehentai' for a currently accepted source page, or null.
  // Extend this function together with @match when a new source is supported.
  // WNACG album id from a path that may carry a numbered-photo-page segment.
  // Accepted shapes: /photos-index-aid-N.html, /download-index-aid-N.html,
  // /photos-slide-aid-N.html, and /{photos-index,photos-slide}-page-P-aid-N.html
  // (P = 1..999999, 1-6 digits, same rules as the WHC backend). Page numbers
  // only select a photo page of the same album; the submitted URL is always
  // the original anchor/current href. download-index has no page-qualified form.
  function wnacgAlbumId(pathname) {
    var wm = /^\/(photos-index|download-index|photos-slide)-aid-([0-9]+)\.html\/?$/.exec(pathname);
    if (!wm) {
      var pm = /^\/(photos-index|photos-slide)-page-([0-9]{1,6})-aid-([0-9]+)\.html\/?$/.exec(pathname);
      if (!pm || Number(pm[2]) < 1) return null;
      wm = [null, pm[1], pm[3]];
    }
    var albumId = wm[2].replace(/^0+/, '');
    if (!albumId || albumId.length > 12) return null;
    return albumId;
  }

  function classifySource(href) {
    var u;
    try {
      u = new URL(href);
    } catch (e) {
      return null;
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    var host = u.hostname.toLowerCase();
    if (host === 'www.wnacg.com' || host === 'wnacg.com') {
      if (!wnacgAlbumId(u.pathname)) return null;
      return 'wnacg';
    }
    if (host === 'e-hentai.org') {
      var em = /^\/g\/([0-9]+)\/([a-fA-F0-9]{4,64})\/?$/.exec(u.pathname);
      if (!em) return null;
      var gid = em[1].replace(/^0+/, '');
      if (!gid || gid.length > 18) return null;
      return 'ehentai';
    }
    return null;
  }

  function normalizeEndpoint(raw) {
    if (typeof raw !== 'string') return null;
    var s = raw.trim();
    if (!s) return null;
    var m = ENDPOINT_RE.exec(s);
    if (!m) return null;
    if (m[1] === '.' || m[1] === '..') return null;
    return ENDPOINT_BASE + m[1];
  }

  // ---------- Response handling (all server text is untrusted text) ----------

  function cleanText(value, maxLen) {
    if (typeof value !== 'string') return '';
    var s = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    var chars = Array.from(s);
    if (chars.length > maxLen) return chars.slice(0, maxLen - 1).join('') + '…';
    return s;
  }

  function parseJson(text) {
    if (typeof text !== 'string' || !text.trim()) return null;
    try {
      var obj = JSON.parse(text);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
    } catch (e) {}
    return null;
  }

  function redactSecrets(text, endpoint) {
    var s = String(text);
    var token = endpoint.slice(endpoint.lastIndexOf('/') + 1);
    var hidden = [endpoint];
    if (token.length >= 4) hidden.push(token);
    for (var i = 0; i < hidden.length; i++) {
      if (hidden[i]) s = s.split(hidden[i]).join('[已隐藏]');
    }
    return s;
  }

  function serverDetail(parsed) {
    if (!parsed || typeof parsed !== 'object') return '';
    var message = cleanText(parsed.message, 220);
    var error = cleanText(parsed.error, 100);
    var errorCode = cleanText(parsed.error_code, 100);
    var detail = message || error || errorCode;
    if (message && error && message !== error) detail = message + ' [' + error + ']';
    return cleanText(detail, 320);
  }

  function httpErrorText(status, parsed) {
    var detail = serverDetail(parsed);
    var suffix = detail ? ' 服务端说明：' + detail : '';
    if (status === 401) {
      return '入口地址中的令牌无效或已更新。请从 Tampermonkey 菜单「设置 WHC 投递地址」重新粘贴完整入口 URL。';
    }
    if (status === 400) {
      return '请求被拒绝（HTTP 400）。' + (detail ? '服务端说明：' + detail : '请检查入口地址及当前页面 URL。');
    }
    if (status === 405) return '入口不接受这个请求方法（HTTP 405）。请确认入口地址完整正确。' + suffix;
    if (status === 413) return 'URL 或请求过长（HTTP 413），本次无法投递。' + suffix;
    if (status === 415) return '入口不接受这个请求格式（HTTP 415）。' + suffix;
    if (status === 429) return '提交太频繁（HTTP 429），请稍后再试。' + suffix;
    if (status === 502 || status === 503 || status === 504) {
      return 'Dagu 暂时无法接收（HTTP ' + status + '），请稍后重试。' + suffix;
    }
    return '请求失败（HTTP ' + status + '）。' + suffix;
  }

  // Returns { kind: 'success' | 'error' | 'warning', text }. A success is only
  // reported for an application-level ok === true with a 2xx HTTP status.
  function classifyResponse(res, endpoint) {
    var status = Number(res && res.status);
    if (!isFinite(status)) status = 0;
    var text = res && typeof res.responseText === 'string' ? res.responseText : '';
    var parsed = parseJson(text);

    if (status >= 200 && status < 300) {
      if (parsed && parsed.ok === true) {
        var runId = typeof parsed.runId === 'string' ? cleanText(parsed.runId, 120) : '';
        var lines = [
          '已提交到 Dagu（HTTP ' + status + '，已受理）。',
          '后台会继续校验和处理；已受理不代表下载成功，也不保证页面一定受支持。',
          runId ? 'runId: ' + runId : 'runId: 未返回',
          '可凭 runId 在 Dagu 查看；需要时可手动再次点击投递。'
        ];
        return { kind: 'success', text: redactSecrets(lines.join('\n'), endpoint) };
      }
      if (parsed && parsed.ok === false) {
        var d = serverDetail(parsed);
        return {
          kind: 'error',
          text: redactSecrets('入口没有受理这次投递（HTTP ' + status + '）。' + (d ? '服务端说明：' + d : '服务器返回 ok:false。'), endpoint)
        };
      }
      return {
        kind: 'warning',
        text: '入口响应无法确认（HTTP ' + status + '）：没有得到预期的 JSON 成功结果。结果未知，可能已受理；请先不要重复提交，稍后再试。'
      };
    }

    if (status === 0) {
      return { kind: 'warning', text: '没有收到入口的 HTTP 响应，结果未知：可能已受理。请先不要重复提交，稍后再试。' };
    }
    return { kind: 'error', text: redactSecrets(httpErrorText(status, parsed), endpoint) };
  }

  // ---------- UI (closed shadow root; only our own nodes are touched) ----------

  var host;
  var shadow;
  var panel;
  var mainButton;
  var overrideButton;
  var statusEl;
  var collapseButton;
  var inFlight = false;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function applyStyles(root, cssText) {
    var css = cssText || CSS;
    try {
      if (typeof CSSStyleSheet === 'function') {
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        root.adoptedStyleSheets = [sheet];
        return;
      }
    } catch (e) {}
    try {
      var style = document.createElement('style');
      style.textContent = css;
      root.appendChild(style);
    } catch (e) {}
  }

  function setStatus(text, kind) {
    statusEl.textContent = String(text);
    statusEl.setAttribute('data-kind', kind || 'info');
  }

  function setCollapsed(collapsed) {
    panel.className = collapsed ? 'panel collapsed' : 'panel';
    collapseButton.textContent = collapsed ? '展开' : '收起';
    collapseButton.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    collapseButton.setAttribute('aria-label', collapsed ? '展开 WHC 投递面板' : '收起 WHC 投递面板');
  }

  function buildUi() {
    host = document.createElement('div');
    host.id = HOST_ID;
    shadow = host.attachShadow({ mode: 'closed' });
    applyStyles(shadow);

    panel = el('div', 'panel');
    var header = el('div', 'header');
    var heading = el('span', 'heading', PANEL_TITLE);
    collapseButton = el('button', 'collapse', '收起');
    collapseButton.setAttribute('type', 'button');
    collapseButton.setAttribute('aria-expanded', 'true');
    collapseButton.setAttribute('aria-label', '收起 WHC 投递面板');
    header.appendChild(heading);
    header.appendChild(collapseButton);

    var body = el('div', 'body');
    mainButton = el('button', 'submit', '投递到 WHC');
    mainButton.setAttribute('type', 'button');
    overrideButton = el('button', 'override', '仍要提交当前页');
    overrideButton.setAttribute('type', 'button');
    overrideButton.hidden = true;
    statusEl = el('div', 'status', '');
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    statusEl.setAttribute('data-kind', 'info');
    var note = el('div', 'note', '仅在你点击时发送当前页面 URL 或所选缩略图链接；不自动提交。');

    body.appendChild(mainButton);
    body.appendChild(overrideButton);
    body.appendChild(statusEl);
    body.appendChild(note);
    panel.appendChild(header);
    panel.appendChild(body);
    shadow.appendChild(panel);

    collapseButton.addEventListener('click', function () {
      setCollapsed(panel.className.indexOf('collapsed') === -1);
    });
    mainButton.addEventListener('click', onMainClick);
    overrideButton.addEventListener('click', onOverrideClick);

    var mount = document.body || document.documentElement;
    mount.appendChild(host);
  }

  // ---------- Local settings (stored only through the GM_* storage API) ----------

  function readEndpoint() {
    var raw;
    try {
      raw = GM_getValue(CFG_KEY, '');
    } catch (e) {
      return { state: 'error', endpoint: null };
    }
    if (raw === undefined || raw === null || raw === '') return { state: 'empty', endpoint: null };
    var endpoint = normalizeEndpoint(raw);
    if (!endpoint) return { state: 'invalid', endpoint: null };
    return { state: 'ok', endpoint: endpoint };
  }

  function promptForEndpoint() {
    var input;
    try {
      input = window.prompt(PROMPT_TEXT, '');
    } catch (e) {
      return { ok: false, code: 'prompt' };
    }
    if (input === null) return { ok: false, code: 'cancel' };
    var endpoint = normalizeEndpoint(input);
    if (!endpoint) return { ok: false, code: 'invalid' };
    try {
      GM_setValue(CFG_KEY, endpoint);
    } catch (e) {
      return { ok: false, code: 'storage' };
    }
    return { ok: true, endpoint: endpoint };
  }

  function showPromptFailure(code, fromMenu) {
    if (code === 'cancel') {
      setStatus(fromMenu ? '已取消设置；入口地址未改动。' : '已取消设置，未发送请求。', 'info');
      return;
    }
    if (code === 'invalid') {
      setStatus('入口地址格式无效，没有保存' + (fromMenu ? '。' : '，也未发送请求。') +
        '需要形如 https://da.c.gatepro.cn/whc/<令牌> 的完整 https 地址（只允许该主机及路径，不含查询参数）。', 'error');
      return;
    }
    if (code === 'storage') {
      setStatus('无法保存入口地址' + (fromMenu ? '。' : '，未发送请求。') + '请检查 Tampermonkey 设置后重试。', 'error');
      return;
    }
    setStatus('无法打开设置输入框' + (fromMenu ? '。' : '，未发送请求。') + '请使用 Tampermonkey 菜单「设置 WHC 投递地址」。', 'error');
  }

  function onMenuSet() {
    var result = promptForEndpoint();
    if (!result.ok) {
      showPromptFailure(result.code, true);
      return;
    }
    setStatus('入口地址已保存。可以点击「投递到 WHC」提交当前页面。', 'info');
  }

  function onMenuClear() {
    try {
      GM_deleteValue(CFG_KEY);
    } catch (e) {
      setStatus('无法清除入口地址，请检查 Tampermonkey 设置。', 'error');
      return;
    }
    setStatus('已清除入口地址。', 'info');
  }

  function getEndpointForSubmit() {
    var st = readEndpoint();
    if (st.state === 'ok') return st.endpoint;
    if (st.state === 'empty') {
      var result = promptForEndpoint();
      if (!result.ok) {
        showPromptFailure(result.code, false);
        return null;
      }
      return result.endpoint;
    }
    if (st.state === 'invalid') {
      setStatus('已保存的入口地址格式无效，未发送请求。请使用 Tampermonkey 菜单「设置 WHC 投递地址」重新设置。', 'error');
      return null;
    }
    setStatus('无法读取入口地址设置，未发送请求。请检查 Tampermonkey 设置。', 'error');
    return null;
  }

  // ---------- Submission (manual only: no timers, no retries, no polling) ----------

  function beginSubmit(href, endpoint) {
    var body;
    try {
      body = new URLSearchParams({ url: href }).toString();
    } catch (e) {
      setStatus('无法构造提交内容，未发送请求。', 'error');
      return;
    }

    inFlight = true;
    var settled = false;
    mainButton.disabled = true;
    overrideButton.disabled = true;
    mainButton.textContent = '正在提交…';
    setStatus('正在提交到 WHC…', 'pending');

    var finish = function (kind, message) {
      if (settled) return;
      settled = true;
      inFlight = false;
      mainButton.disabled = false;
      overrideButton.disabled = false;
      mainButton.textContent = '投递到 WHC';
      setStatus(message, kind);
    };

    var onLoad = function (res) {
      if (settled) return;
      var outcome;
      try {
        outcome = classifyResponse(res, endpoint);
      } catch (e) {
        outcome = { kind: 'warning', text: '无法解析入口响应，结果未知：可能已受理。请先不要重复提交，稍后再试。' };
      }
      finish(outcome.kind, outcome.text);
    };

    try {
      GM_xmlhttpRequest({
        method: 'POST',
        url: endpoint,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        data: body,
        timeout: REQUEST_TIMEOUT_MS,
        anonymous: true,
        onload: onLoad,
        onerror: function () {
          finish('warning', '网络错误，结果未知：可能已受理。请先不要重复提交，稍后再试。');
        },
        ontimeout: function () {
          finish('warning', '请求超时，结果未知：可能已受理。请先不要重复提交，稍后再试。');
        },
        onabort: function () {
          finish('warning', '请求已中止，结果未知：可能已受理。请先不要重复提交，稍后再试。');
        }
      });
    } catch (e) {
      finish('warning', '无法发出请求，结果未知：可能已受理。请先不要重复提交，稍后再试。');
    }
  }

  function submitCurrent(href) {
    var endpoint = getEndpointForSubmit();
    if (!endpoint) return;
    beginSubmit(href, endpoint);
  }

  function onMainClick() {
    if (inFlight) return;
    var href = String(location.href);
    if (!isWebUrl(href)) {
      setStatus('当前页面不是普通 HTTP(S) 地址（或带有登录信息），无法投递。', 'error');
      return;
    }
    if (!classifySource(href)) {
      overrideButton.hidden = false;
      setStatus('当前页面暂不支持直接投递（不在已识别的 WNACG / E-Hentai 图库页面范围）。如确认后端已支持此页面，可点「仍要提交当前页」，由后端校验。', 'warning');
      return;
    }
    overrideButton.hidden = true;
    submitCurrent(href);
  }

  function onOverrideClick() {
    if (inFlight) return;
    var href = String(location.href);
    if (!isWebUrl(href)) {
      setStatus('当前页面不是普通 HTTP(S) 地址（或带有登录信息），无法投递。', 'error');
      return;
    }
    submitCurrent(href);
  }

  // ---------- Per-thumbnail buttons (closed shadow overlay, manual only) ----------
  //
  // The real WNACG listings use <a href="/photos-index-aid-N.html"><img ...></a>
  // for the visual thumbnail and a separate text-only <a> for the title. The
  // scanner below accepts BOTH kinds of image layer on the link itself or a
  // descendant: a content <img> (measured by layout, NOT by load state) and a
  // literal CSS background-image (computed style plus ::before/::after and
  // lazy data-bg attributes). Only anchors whose href already passes
  // classifySource() are considered, so site logos/menus and title-only links
  // do not receive a button. One canonical target gets at most one button.

  var THUMB_HOST_ID = 'whc-userscript-thumbs-8e4b2d';
  var THUMB_MIN_SIDE = 48;
  var THUMB_MIN_AREA = THUMB_MIN_SIDE * THUMB_MIN_SIDE;
  var THUMB_BUTTON_WIDTH = 72;
  var THUMB_BUTTON_HEIGHT = 30;
  var THUMB_LABELS = {
    idle: '下载', pending: '提交中…', success: '已受理', error: '重试', warning: '待确认'
  };

  var thumbHost = null;
  var thumbShadow = null;
  var thumbLayer = null;
  var thumbRecords = new Map();
  var thumbObserver = null;
  var thumbRafId = 0;
  var thumbScanQueued = false;
  var thumbPositionQueued = false;

  // Canonical identity used ONLY to avoid duplicate buttons for the same
  // gallery (query, fragment, trailing slash and WNACG index variant ignored).
  // The submitted URL is always the anchor href at click time, unchanged.
  function targetKey(href) {
    var u;
    try { u = new URL(href); } catch (e) { return null; }
    var kind = classifySource(href);
    if (kind === 'wnacg') {
      var wnid = wnacgAlbumId(u.pathname);
      if (!wnid) return null;
      return 'wnacg:' + wnid;
    }
    if (kind === 'ehentai') {
      var em = /^\/g\/([0-9]+)\/([a-fA-F0-9]{4,64})\/?$/.exec(u.pathname);
      if (!em) return null;
      return 'ehentai:' + em[1].replace(/^0+/, '') + '/' + em[2].toLowerCase();
    }
    return null;
  }

  function boxOf(rect) {
    if (!rect) return null;
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  function viewportSize() {
    return {
      width: window.innerWidth || document.documentElement.clientWidth || 0,
      height: window.innerHeight || document.documentElement.clientHeight || 0
    };
  }

  function isSignificant(box) {
    return !!box && box.width >= THUMB_MIN_SIDE && box.height >= THUMB_MIN_SIDE &&
      box.width * box.height >= THUMB_MIN_AREA;
  }

  function styleOf(node, pseudo) {
    try {
      if (!window.getComputedStyle) return null;
      return window.getComputedStyle(node, pseudo || null);
    } catch (e) {
      return null;
    }
  }

  function styleHides(cs) {
    if (!cs) return false;
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
    if (cs.opacity !== undefined && cs.opacity !== '' && Number(cs.opacity) === 0) return true;
    return false;
  }

  function hasBackgroundUrl(cs) {
    return !!(cs && typeof cs.backgroundImage === 'string' && /url\(/i.test(cs.backgroundImage));
  }

  function hasLazyBackground(el) {
    var v = el.getAttribute('data-bg') || el.getAttribute('data-background-image');
    return typeof v === 'string' && v.trim().length > 0;
  }

  // A candidate layer must be a large visual part OF this anchor. Viewport
  // intersection is handled only when positioning buttons: every thumbnail
  // on a long page gets a record, visible or not yet scrolled to.
  // Returns { layer: Element, box: {left,top,width,height}, type: 'img'|'bg', area }.
  // Reading layout/computed styles never loads an image and never reads text.
  // The anchor's own box is deliberately not required to be large: a common
  // pattern is <a><div style="background-image:..."></div></a>, where the
  // anchor box may collapse, while the visible layer below is large.
  function measureAnchor(anchor) {
    if (styleHides(styleOf(anchor))) return null;

    var best = null;
    var consider = function (node, box, type) {
      // Out-of-viewport candidates are still recorded (so scrolling reveals
      // them without a DOM mutation); updateThumbPositions hides their button
      // until they intersect the viewport.
      if (!isSignificant(box)) return;
      var candidate = { layer: node, box: box, type: type, area: box.width * box.height };
      if (!best) { best = candidate; return; }
      // An actual content image is the primary signal; otherwise take the
      // largest qualifying background layer (not a tiny sprite/icon).
      if (type !== best.type) {
        if (type === 'img') best = candidate;
        return;
      }
      if (candidate.area > best.area) best = candidate;
    };

    var images = anchor.querySelectorAll('img');
    for (var i = 0; i < images.length; i++) {
      var img = images[i];
      if (styleHides(styleOf(img))) continue;
      consider(img, boxOf(img.getBoundingClientRect()), 'img');
    }

    // Check the anchor itself plus its descendant layers (never site-wide
    // ancestors/backgrounds, so generic <li> backgrounds are not counted).
    var nodes = [anchor].concat(Array.prototype.slice.call(anchor.querySelectorAll('*' ), 0, 160));
    for (var j = 0; j < nodes.length; j++) {
      var node = nodes[j];
      var cs = styleOf(node);
      if (styleHides(cs)) continue;
      var box = boxOf(node.getBoundingClientRect());
      if (!isSignificant(box)) continue;
      if (hasBackgroundUrl(cs) || hasLazyBackground(node)) consider(node, box, 'bg');
      var before = styleOf(node, '::before');
      if (before && !styleHides(before) && hasBackgroundUrl(before)) consider(node, box, 'bg');
      var after = styleOf(node, '::after');
      if (after && !styleHides(after) && hasBackgroundUrl(after)) consider(node, box, 'bg');
    }
    return best;
  }

  // e-hentai standard compact list: each gallery <tr> has a hover preview
  // .glthumb (#it<gid>) in td.gl2c (visibility:hidden by default, not a link)
  // and exactly one gallery anchor in td.gl3c.glname. Attach a button to the
  // VISIBLE title link's top-right corner instead of the hidden preview area;
  // hover preview remains the site's own business. Returns null when the row
  // is ambiguous, the gid does not match, or the anchor is not a supported
  // e-hentai gallery URL.
  function ehentaiRowCandidate(thumb) {
    var row = thumb;
    while (row && row.tagName !== 'TR') row = row.parentNode;
    if (!row) return null;
    var links = row.querySelectorAll('td.gl3c.glname a[href]');
    var chosen = null;
    var chosenHref = null;
    for (var i = 0; i < links.length; i++) {
      var href = links[i].href;
      if (typeof href !== 'string' || classifySource(href) !== 'ehentai') continue;
      if (chosen && href !== chosenHref) return null; // ambiguous: never guess
      chosen = links[i];
      chosenHref = href;
    }
    if (!chosen) return null;
    var key = targetKey(chosenHref);
    if (!key || key.indexOf('ehentai:') !== 0) return null;
    var gid = key.slice('ehentai:'.length).split('/')[0];
    var tm = /^it([0-9]+)$/.exec(thumb.id || '');
    if (!tm || tm[1].replace(/^0+/, '') !== gid) return null;
    if (styleHides(styleOf(chosen))) return null;
    var box = boxOf(chosen.getBoundingClientRect());
    // The real e-h title anchor is wide but only ~45px tall (below the 48px
    // thumbnail threshold), so use its own usable-size check.
    if (!box || box.width < 36 || box.height < 20) return null;
    return { key: key, candidate: { anchor: chosen, layer: chosen, href: chosenHref, type: 'ehrow', place: 'top', area: box.width * box.height } };
  }

  function scanEhentaiRows(candidates) {
    var host = '';
    try { host = new URL(location.href).hostname.toLowerCase(); } catch (e) { return; }
    if (host !== 'e-hentai.org') return;
    var thumbs;
    try { thumbs = document.querySelectorAll('table.itg.gltc .glthumb'); } catch (e) { return; }
    for (var i = 0; i < thumbs.length; i++) {
      var found = ehentaiRowCandidate(thumbs[i]);
      if (!found) continue;
      // Existing anchor-based candidates (an <img>/background inside a link)
      // always win: this row fallback only fills gaps, never duplicates.
      if (!candidates.has(found.key)) candidates.set(found.key, found.candidate);
    }
  }

  function buildThumbButton(record) {
    var button = el('button', 'thumb-button', THUMB_LABELS.idle);
    button.setAttribute('type', 'button');
    button.setAttribute('data-state', 'idle');
    button.hidden = true;
    button.addEventListener('click', function (event) { onThumbClick(event, record); });
    thumbLayer.appendChild(button);
    record.button = button;
    applyThumbButton(record);
  }

  function applyThumbButton(record) {
    var state = record.pending ? 'pending' : record.state;
    var label = THUMB_LABELS[state] || THUMB_LABELS.idle;
    record.button.textContent = label;
    record.button.setAttribute('data-state', state);
    record.button.disabled = !!record.pending;
    record.button.setAttribute('aria-label', label + '：投递此链接到 WHC');
    var tip;
    if (state === 'idle') tip = '提交此缩略图链接到 WHC（由 Dagu 后台下载入库）';
    else if (state === 'pending') tip = '正在提交此链接到 WHC…';
    else if (state === 'success') tip = '已提交到 Dagu 并受理（不代表下载完成）；可再次点击手动重提';
    else if (state === 'warning') tip = '提交结果未知，可能已受理；请先不要重复提交，稍后可手动重试';
    else tip = '提交失败或未受理；点击可手动重试';
    record.button.title = tip;
  }

  function createThumbRecord(key, candidate) {
    var record = {
      key: key, button: null, anchor: candidate.anchor, layer: candidate.layer, href: candidate.href,
      place: candidate.place || 'bottom',
      state: 'idle', pending: false, detail: ''
    };
    thumbRecords.set(key, record);
    buildThumbButton(record);
    return record;
  }

  function reconcileThumbCandidates(candidates) {
    candidates.forEach(function (candidate, key) {
      var record = thumbRecords.get(key);
      if (!record) record = createThumbRecord(key, candidate);
      record.anchor = candidate.anchor;
      record.layer = candidate.layer;
      record.href = candidate.href;
      record.place = candidate.place || 'bottom';
      if (!record.pending) applyThumbButton(record);
    });
    thumbRecords.forEach(function (record, key) {
      if (candidates.has(key)) return;
      record.anchor = null;
      record.layer = null;
      record.button.hidden = true;
      if (!record.pending) {
        if (record.button.parentNode === thumbLayer) thumbLayer.removeChild(record.button);
        thumbRecords.delete(key);
      }
    });
  }

  function scanThumbnails() {
    thumbScanQueued = false;
    if (!thumbLayer) return;
    var anchors;
    try { anchors = document.querySelectorAll('a[href]'); } catch (e) { return; }
    var candidates = new Map();
    for (var i = 0; i < anchors.length; i++) {
      var anchor = anchors[i];
      var href = anchor.href;
      if (typeof href !== 'string' || !classifySource(href)) continue;
      var key = targetKey(href);
      if (!key) continue;
      var measured = measureAnchor(anchor);
      if (!measured) continue;
      var prev = candidates.get(key);
      if (!prev || (measured.type === 'img' && prev.type !== 'img') ||
        (measured.type === prev.type && measured.area > prev.area)) {
        candidates.set(key, { anchor: anchor, layer: measured.layer, href: href, type: measured.type, area: measured.area });
      }
    }
    scanEhentaiRows(candidates);
    reconcileThumbCandidates(candidates);
    updateThumbPositions();
  }

  // Positions are recomputed in a read-then-write pass from current layer rects.
  // Offscreen/hidden anchors have no visible button; visible intersections are
  // clamped so the button stays on screen.
  function updateThumbPositions() {
    thumbPositionQueued = false;
    if (!thumbLayer) return;
    var vp = viewportSize();
    var plans = [];
    thumbRecords.forEach(function (record) {
      if (!record.anchor || !record.layer) {
        plans.push({ record: record, hidden: true, left: 0, top: 0 });
        return;
      }
      var box = boxOf(record.layer.getBoundingClientRect());
      var left = Math.max(box.left, 0);
      var top = Math.max(box.top, 0);
      var right = Math.min(box.left + box.width, vp.width);
      var bottom = Math.min(box.top + box.height, vp.height);
      if (right - left < 36 || bottom - top < 20) {
        plans.push({ record: record, hidden: true, left: 0, top: 0 });
        return;
      }
      var x, y;
      if (record.place === 'top') {
        // e-h row button: top-right corner of the visible title link, so the
        // start of the title remains readable and clickable, never floats
        // over the hidden hover preview.
        x = Math.max(Math.max(left, 0), right - THUMB_BUTTON_WIDTH - 6);
        y = Math.max(Math.max(top, 0), Math.min(top + 3, bottom - THUMB_BUTTON_HEIGHT - 3));
      } else {
        x = Math.max(0, Math.min(right - THUMB_BUTTON_WIDTH - 6, vp.width - THUMB_BUTTON_WIDTH));
        y = Math.max(0, Math.min(bottom - THUMB_BUTTON_HEIGHT - 6, vp.height - THUMB_BUTTON_HEIGHT));
        if (x < left) x = Math.max(0, left);
        if (y < top) y = Math.max(0, top);
      }
      plans.push({ record: record, hidden: false, left: Math.round(x), top: Math.round(y) });
    });
    for (var i = 0; i < plans.length; i++) {
      var plan = plans[i];
      plan.record.button.hidden = plan.hidden;
      if (!plan.hidden) {
        plan.record.button.style.left = plan.left + 'px';
        plan.record.button.style.top = plan.top + 'px';
      }
    }
  }

  function runThumbRaf() {
    thumbRafId = 0;
    if (thumbScanQueued) {
      scanThumbnails();
      thumbScanQueued = false;
      thumbPositionQueued = false;
      return;
    }
    if (thumbPositionQueued) {
      thumbPositionQueued = false;
      updateThumbPositions();
    }
  }

  function queueThumbRaf() {
    if (thumbRafId) return;
    if (typeof requestAnimationFrame === 'function') {
      thumbRafId = requestAnimationFrame(runThumbRaf) || 1;
    } else {
      runThumbRaf();
    }
  }

  function scheduleThumbScan() {
    if (!thumbLayer) return;
    thumbScanQueued = true;
    queueThumbRaf();
  }

  function scheduleThumbPositions() {
    if (!thumbLayer || thumbScanQueued) return;
    thumbPositionQueued = true;
    queueThumbRaf();
  }

  function startThumbCard(record) {
    record.pending = true;
    record.state = 'pending';
    record.detail = '';
    applyThumbButton(record);
  }

  function finishThumbCard(record, kind, message) {
    record.pending = false;
    record.state = kind;
    record.detail = message;
    applyThumbButton(record);
    setStatus('所选链接：' + message, kind);
    if (!record.anchor) {
      if (record.button.parentNode === thumbLayer) thumbLayer.removeChild(record.button);
      if (thumbRecords.get(record.key) === record) thumbRecords.delete(record.key);
    }
  }

  function beginThumbSubmit(record) {
    var anchor = record.anchor;
    if (!anchor) return;
    var href = anchor.href;
    if (!classifySource(href)) {
      setStatus('所选链接已不再是当前支持的投递目标，未发送请求。', 'error');
      scheduleThumbScan();
      return;
    }
    var endpoint = getEndpointForSubmit();
    if (!endpoint) return;
    var body;
    try {
      body = new URLSearchParams({ url: href }).toString();
    } catch (e) {
      setStatus('无法构造提交内容，未发送请求。', 'error');
      return;
    }

    startThumbCard(record);
    setStatus('正在提交所选链接到 WHC…', 'pending');
    var settled = false;
    var finish = function (kind, message) {
      if (settled) return;
      settled = true;
      finishThumbCard(record, kind, message);
    };
    try {
      GM_xmlhttpRequest({
        method: 'POST',
        url: endpoint,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        data: body,
        timeout: REQUEST_TIMEOUT_MS,
        anonymous: true,
        onload: function (res) {
          if (settled) return;
          var outcome;
          try { outcome = classifyResponse(res, endpoint); }
          catch (e) { outcome = { kind: 'warning', text: '无法解析入口响应，结果未知：可能已受理。请先不要重复提交，稍后再试。' }; }
          finish(outcome.kind, outcome.text);
        },
        onerror: function () { finish('warning', '网络错误，结果未知：可能已受理。请先不要重复提交，稍后再试。'); },
        ontimeout: function () { finish('warning', '请求超时，结果未知：可能已受理。请先不要重复提交，稍后再试。'); },
        onabort: function () { finish('warning', '请求已中止，结果未知：可能已受理。请先不要重复提交，稍后再试。'); }
      });
    } catch (e) {
      finish('warning', '无法发出请求，结果未知：可能已受理。请先不要重复提交，稍后再试。');
    }
  }

  function onThumbClick(event, record) {
    // The button lives in our own closed shadow overlay, NOT inside the site
    // anchor. Stop the event before any site handler so the thumbnail link
    // never navigates; only the explicit GM POST below happens.
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    if (record.pending) return;
    beginThumbSubmit(record);
  }

  function initThumbnailButtons() {
    if (thumbLayer || document.getElementById(THUMB_HOST_ID)) return;
    thumbHost = document.createElement('div');
    thumbHost.id = THUMB_HOST_ID;
    thumbShadow = thumbHost.attachShadow({ mode: 'closed' });
    applyStyles(thumbShadow, THUMB_CSS);
    thumbLayer = el('div', 'thumb-layer');
    thumbShadow.appendChild(thumbLayer);

    var mount = document.documentElement || document.body;
    mount.appendChild(thumbHost);

    if (window.addEventListener) {
      window.addEventListener('scroll', scheduleThumbPositions, { capture: true, passive: true });
      window.addEventListener('resize', scheduleThumbPositions);
    }
    if (typeof MutationObserver === 'function') {
      try {
        thumbObserver = new MutationObserver(function () { scheduleThumbScan(); });
        thumbObserver.observe(document.documentElement, {
          childList: true, subtree: true, attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'href', 'src', 'srcset', 'data-src']
        });
      } catch (e) { thumbObserver = null; }
    }
    scheduleThumbScan();
  }

  function init() {
    if (document.getElementById(HOST_ID)) return; // injected twice: keep the first panel
    buildUi();

    initThumbnailButtons();


    try { GM_registerMenuCommand('设置 WHC 投递地址', onMenuSet); } catch (e) {}
    try { GM_registerMenuCommand('清除 WHC 投递地址', onMenuClear); } catch (e) {}

    var st = readEndpoint();
    if (st.state === 'ok') {
      setStatus('入口地址已设置。点击「投递到 WHC」提交当前页面；列表页缩略图上的「下载」提交该链接。', 'info');
    } else if (st.state === 'empty') {
      setStatus('尚未设置入口地址；首次点击「投递到 WHC」时会提示粘贴完整入口 URL。', 'info');
    } else if (st.state === 'invalid') {
      setStatus('已保存的入口地址格式无效。请使用 Tampermonkey 菜单「设置 WHC 投递地址」重新设置。', 'error');
    } else {
      setStatus('无法读取入口地址设置，请检查 Tampermonkey 设置。', 'error');
    }
  }

  init();
})();
