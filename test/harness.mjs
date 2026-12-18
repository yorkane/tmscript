// Minimal DOM + Tampermonkey mock used ONLY by the local test suite.
// It executes the real whc.user.js source in a node:vm context; no network.
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const SCRIPT_PATH = fileURLToPath(new URL('../whc.user.js', import.meta.url));
export const SCRIPT_SOURCE = fs.readFileSync(SCRIPT_PATH, 'utf8');

class FakeElement {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.className = '';
    this.id = '';
    this.textContent = '';
    this.attributes = {};
    this.listeners = new Map();
    this.hidden = false;
    this.disabled = false;
    this.shadowRootInternal = null;
    this.adoptedStyleSheets = [];
    this.style = {};
    this.rect = { left: 0, top: 0, width: 0, height: 0 };
    this.computedStyle = { display: 'inline', visibility: 'visible', opacity: '1', backgroundImage: 'none' };
    this.pseudoStyles = {};
    this.href = undefined;
    this.lastClickEvent = null;
  }
  appendChild(child) {
    this.children.push(child);
    child.parentNode = this;
    return child;
  }
  attachShadow(options) {
    if (this.shadowRootInternal) throw new Error('shadow root already attached');
    this.shadowMode = options && options.mode;
    this.shadowRootInternal = new FakeElement('#shadow-root', this.ownerDocument);
    this.shadowRootInternal.host = this;
    return this.shadowRootInternal;
  }
  get shadowRoot() { return null; } // closed mode: not exposed to the page
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type) || [];
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  removeAttribute(name) { delete this.attributes[name]; }
  click() {
    if (this.disabled) return false;
    const event = {
      type: 'click', target: this, currentTarget: this, defaultPrevented: false, propagationStopped: false,
      immediateStopped: false,
      preventDefault() { event.defaultPrevented = true; },
      stopPropagation() { event.propagationStopped = true; },
      stopImmediatePropagation() { event.immediateStopped = true; }
    };
    this.lastClickEvent = event;
    for (const fn of (this.listeners.get('click') || []).slice()) {
      if (event.immediateStopped) break;
      fn(event);
    }
    return true;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) { this.children.splice(i, 1); child.parentNode = null; }
    return child;
  }
  getBoundingClientRect() {
    const r = this.rect || {};
    return {
      left: r.left || 0, top: r.top || 0, width: r.width || 0, height: r.height || 0,
      right: (r.left || 0) + (r.width || 0), bottom: (r.top || 0) + (r.height || 0)
    };
  }
  hasClass(name) { return String(this.className || '').split(/\s+/).includes(name); }
  matchesSelector(selector) {
    const s = String(selector).trim();
    if (s === '*') return this.tagName !== '#SHADOW-ROOT';
    if (s === 'img') return this.tagName === 'IMG';
    if (s === 'a[href]') return this.tagName === 'A' && typeof this.href === 'string' && this.href.length > 0;
    if (s === 'table.itg.gltc .glthumb') {
      if (!this.hasClass('glthumb')) return false;
      let p = this.parentNode;
      while (p) {
        if (p.tagName === 'TABLE' && p.hasClass('itg') && p.hasClass('gltc')) return true;
        p = p.parentNode;
      }
      return false;
    }
    if (s === 'td.gl3c.glname a[href]') {
      if (this.tagName !== 'A' || typeof this.href !== 'string' || !this.href) return false;
      let p = this.parentNode;
      while (p) {
        if (p.tagName === 'TD' && p.hasClass('gl3c') && p.hasClass('glname')) return true;
        p = p.parentNode;
      }
      return false;
    }
    throw new Error('FakeElement.querySelectorAll does not implement selector: ' + selector);
  }
  querySelectorAll(selector) {
    return this.descendants().filter((n) => n.matchesSelector(selector));
  }
  descendants() {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) { out.push(child); walk(child); }
    };
    walk(this);
    return out;
  }
}

class FakeDocument {
  constructor() {
    this.documentElement = new FakeElement('html', this);
    this.body = new FakeElement('body', this);
    this.documentElement.appendChild(this.body);
    this.created = [];
  }
  createElement(tag) {
    this.created.push(String(tag).toLowerCase());
    return new FakeElement(tag, this);
  }
  getElementById(id) {
    const all = [this.documentElement, ...this.documentElement.descendants()];
    return all.find((n) => n.id === id) || null;
  }
  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }
}

// Shared localStorage stand-in. Pass the same object as `storage` to two
// harnesses to simulate reloads or two tabs of the same origin.
export class FakeStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
    this.failReads = false;
    this.failWrites = false;
    this.setCalls = 0;
  }
  getItem(key) {
    if (this.failReads) throw new Error('mock localStorage read blocked');
    return this.map.has(String(key)) ? this.map.get(String(key)) : null;
  }
  setItem(key, value) {
    if (this.failWrites) throw new Error('mock localStorage write blocked (quota)');
    this.setCalls += 1;
    this.map.set(String(key), String(value));
  }
  removeItem(key) { this.map.delete(String(key)); }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}

export function createHarness(options = {}) {
  const doc = new FakeDocument();
  const location = { href: options.href || 'https://www.wnacg.com/photos-index-aid-413137.html' };
  const store = new Map(Object.entries(options.store || {}));
  const requests = [];
  const menus = [];
  const promptCalls = [];
  const promptQueue = [...(options.prompts || [])];
  const stats = { getValue: 0, setValue: 0, deleteValue: 0, requests: 0, prompts: 0 };
  let throwOnRequest = Boolean(options.throwOnRequest);
  const windowListeners = new Map();
  const observers = [];
  const rafQueue = new Map();
  let rafNextId = 1;
  const storage = options.storage || new FakeStorage(options.storageInitial || {});
  if (options.failStorageReads) storage.failReads = true;
  if (options.failStorageWrites) storage.failWrites = true;

  const sandbox = {
    document: doc,
    location,
    console, // the script does not log; kept for safety so accidental logs surface in tests
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    innerWidth: options.viewportWidth || 1120,
    innerHeight: options.viewportHeight || 760,
    getComputedStyle: (node, pseudo) => {
      if (pseudo && node.pseudoStyles && node.pseudoStyles[pseudo]) return node.pseudoStyles[pseudo];
      if (pseudo) return { display: 'inline', visibility: 'visible', opacity: '1', backgroundImage: 'none' };
      return node.computedStyle || { display: 'inline', visibility: 'visible', opacity: '1', backgroundImage: 'none' };
    },
    addEventListener: (type, fn) => {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const arr = windowListeners.get(type) || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    requestAnimationFrame: (fn) => {
      const id = rafNextId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    MutationObserver: class {
      constructor(cb) { this.callback = cb; this.options = null; this.target = null; observers.push(this); }
      observe(target, opts) { this.target = target; this.options = opts; }
      disconnect() { this.target = null; }
    }
  };
  sandbox.window = sandbox;
  sandbox.localStorage = storage;
  sandbox.prompt = (text, defaultValue) => {
    stats.prompts += 1;
    promptCalls.push({ text, defaultValue });
    return promptQueue.length ? promptQueue.shift() : null;
  };
  sandbox.GM_getValue = (key, fallback) => {
    stats.getValue += 1;
    if (options.throwOnGetValue) throw new Error('mock GM_getValue failure');
    return store.has(key) ? store.get(key) : fallback;
  };
  sandbox.GM_setValue = (key, value) => {
    stats.setValue += 1;
    store.set(key, value);
  };
  sandbox.GM_deleteValue = (key) => {
    stats.deleteValue += 1;
    store.delete(key);
  };
  sandbox.GM_registerMenuCommand = (label, fn) => {
    menus.push({ label, fn });
  };
  sandbox.GM_xmlhttpRequest = (opts) => {
    stats.requests += 1;
    if (throwOnRequest) throw new Error('mock GM_xmlhttpRequest failure');
    const record = { opts, completed: false };
    requests.push(record);
    return {
      abort() {
        record.aborted = true;
        if (typeof opts.onabort === 'function') opts.onabort({ type: 'abort' });
      }
    };
  };

  vm.createContext(sandbox);
  const run = () => vm.runInContext(SCRIPT_SOURCE, sandbox, { filename: SCRIPT_PATH });
  run();

  const findShadow = () => {
    const host = [...doc.body.children].find((n) => n.id === 'whc-userscript-root-3f7c9a');
    if (!host) return null;
    const root = host.shadowRootInternal;
    const nodes = root ? [...root.children, ...root.descendants()] : [];
    const byClass = (name) => nodes.find((n) => String(n.className || '').split(/\s+/).includes(name)) || null;
    return { host, root, nodes, byClass };
  };
  const sh = findShadow();
  const dom = sh ? {
    panel: sh.byClass('panel'),
    heading: sh.byClass('heading'),
    collapse: sh.byClass('collapse'),
    submit: sh.byClass('submit'),
    override: sh.byClass('override'),
    status: sh.byClass('status'),
    note: sh.byClass('note')
  } : {};

  const respond = (index, response) => {
    const req = requests[index];
    if (!req) throw new Error('no such request ' + index);
    req.completed = true;
    req.opts.onload(response);
  };
  const fire = (index, event) => {
    const req = requests[index];
    if (!req) throw new Error('no such request ' + index);
    req.completed = true;
    if (typeof req.opts['on' + event] === 'function') req.opts['on' + event]({ type: event });
  };
  const invokeMenu = (labelPart) => {
    const entry = menus.find((m) => m.label.includes(labelPart));
    if (!entry) throw new Error('menu not found: ' + labelPart);
    return entry.fn();
  };
  const allVisibleText = () => {
    if (!sh) return '';
    const texts = [sh.host.textContent || ''];
    for (const node of sh.nodes) texts.push(node.textContent || '');
    return texts.join('\n');
  };
  const allMarkup = () => {
    const arr = [];
    const walk = (node) => {
      arr.push(node.tagName, node.className, node.id, JSON.stringify(node.attributes));
      arr.push(node.textContent || '');
      for (const c of node.children) walk(c);
      if (node.shadowRootInternal) walk(node.shadowRootInternal);
    };
    walk(doc.documentElement);
    return arr.join('\n');
  };
  const flushRaf = () => {
    let loops = 0;
    while (rafQueue.size && loops < 100) {
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, fn] of entries) fn(16);
      loops += 1;
    }
  };
  const notifyMutation = () => {
    for (const observer of observers) {
      if (observer.target && typeof observer.callback === 'function') observer.callback([]);
    }
  };
  const dispatchWindow = (type) => {
    for (const fn of (windowListeners.get(type) || []).slice()) fn({ type });
  };
  const dispatchStorage = (key = 'whc.submissions.v1') => {
    for (const fn of (windowListeners.get('storage') || []).slice()) fn({ type: 'storage', key });
  };
  const thumbHost = () => doc.getElementById('whc-userscript-thumbs-8e4b2d');
  const thumbShadow = () => {
    const host = thumbHost();
    return host ? host.shadowRootInternal : null;
  };
  const thumbButtons = () => {
    const root = thumbShadow();
    if (!root) return [];
    return root.descendants().filter((n) => String(n.className || '').split(/\s+/).includes('thumb-button'));
  };
  const visibleThumbButtons = () => thumbButtons().filter((b) => !b.hidden);

  return {
    doc, sandbox, location, store, requests, menus, promptCalls, stats, dom,
    storage, dispatchStorage,
    runAgain: run,
    setThrowOnRequest: (v) => { throwOnRequest = v; },
    pushPrompt: (value) => promptQueue.push(value),
    promptQueue,
    respond, fire, invokeMenu, allVisibleText, allMarkup,
    flushRaf, notifyMutation, dispatchWindow, thumbHost, thumbShadow, thumbButtons, visibleThumbButtons,
    get observerCount() { return observers.length; },
    get observerOptions() { return observers.map((o) => o.options); },
    get windowListenerTypes() { return [...windowListeners.keys()]; },
    get rafPending() { return rafQueue.size; },
    setViewport: (width, height) => { sandbox.innerWidth = width; sandbox.innerHeight = height; },
    get requestCount() { return requests.length; },
    get lastRequest() { return requests[requests.length - 1]; },
    get statusText() { return dom.status ? dom.status.textContent : ''; },
    get statusKind() { return dom.status ? dom.status.getAttribute('data-kind') : ''; }
  };
}

export const TEST_ENDPOINT_TOKEN = 'synthetic.test-token_NOT_REAL_7f3a';
export const TEST_ENDPOINT = 'https://da.c.gatepro.cn/whc/' + TEST_ENDPOINT_TOKEN;