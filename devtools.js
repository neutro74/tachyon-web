// Tachyon's dev tools: a panel docked under the page, working on the active tab's page directly
// (it is on the same origin). Console with a JS input, Elements, Network and Storage.

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k);
  return e;
};
const svg = (d, size = 14) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  return t.content.firstChild;
};
const I = {
  clear: '<circle cx="8" cy="8" r="5.5"/><path d="m4.2 11.8 7.6-7.6"/>',
  pick: '<path d="M3 3h5M3 3v5M13 13l-4.5-4.5M8.5 8.5l1 4 1-2 2-1z"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/>',
  run: '<path d="m5 3.5 7 4.5-7 4.5z"/>',
};
const TABS = [
  ['console', 'Console'],
  ['elements', 'Elements'],
  ['network', 'Network'],
  ['storage', 'Storage'],
];
const MAX_LOGS = 2000;

/** One tab's page, as the dev tools see it. */
class Target {
  constructor(tab) {
    this.tab = tab;
    this.logs = [];
    this.win = null;
    this.listeners = new Set();
  }
  get w() {
    return this.tab.frame?.window ?? null;
  }
  push(entry) {
    this.logs.push(entry);
    if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS);
    for (const fn of this.listeners) fn(entry);
  }
  /** Start listening to the page (again, after a navigation replaced its window). */
  hook() {
    const w = this.w;
    if (!w || this.win === w) return;
    let doc;
    try {
      doc = w.document;
    } catch {
      return;
    }
    if (!doc) return;
    this.win = w;
    const c = w.console;
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
      const orig = c[level];
      if (orig.__tachyon) continue;
      const wrapped = function (...args) {
        target.push({ level, args, time: Date.now() });
        return orig.apply(this, args);
      };
      wrapped.__tachyon = true;
      const target = this;
      try {
        Object.defineProperty(wrapped, 'name', { value: orig.name });
        c[level] = wrapped;
      } catch {}
    }
    w.addEventListener('error', (e) => this.push({ level: 'error', args: [e.error ?? e.message], time: Date.now(), uncaught: true }));
    w.addEventListener('unhandledrejection', (e) => this.push({ level: 'error', args: ['Uncaught (in promise)', e.reason], time: Date.now(), uncaught: true }));
    this.push({ level: 'nav', args: [this.tab.url], time: Date.now() });
  }
}

export class DevTools {
  /**
   * @param {HTMLElement} root   the panel element
   * @param {{ decode(u: string): string | null, cookies(host: string): Promise<any[]>, clearCookie?(c: any): Promise<void>, onResize?(h: number): void }} env
   */
  constructor(root, env) {
    this.root = root;
    this.env = env;
    this.targets = new WeakMap();
    this.target = null;
    this.view = 'console';
    this.isOpen = false;
    this.history = JSON.parse(localStorage.getItem('tachyon:dev-history') || '[]');
    this.histPos = -1;
    this.filter = 'all';
    this.selected = null;
    this.height = Number(localStorage.getItem('tachyon:dev-height')) || Math.round(innerHeight * 0.38);
    this.overlay = h('div', { id: 'dev-highlight' }, h('span'));
    document.body.append(this.overlay);
    this.build();
  }

  // Shell

  build() {
    this.tabsEl = h(
      'div',
      { class: 'dev-tabs' },
      TABS.map(([id, name]) => h('button', { 'data-view': id, onclick: () => this.show(id) }, name)),
    );
    this.toolsEl = h('div', { class: 'dev-tools' });
    this.body = h('div', { class: 'dev-body' });
    const grip = h('div', { class: 'dev-grip', title: 'Drag to resize' });
    grip.addEventListener('pointerdown', (e) => this.drag(e));
    this.root.replaceChildren(
      grip,
      h('header', { class: 'dev-head' }, this.tabsEl, this.toolsEl, h('button', { class: 'dev-icon', title: 'Close', onclick: () => this.close() }, svg(I.close))),
      this.body,
    );
    this.setHeight(this.height);
  }

  drag(e) {
    e.preventDefault();
    const startY = e.clientY;
    const start = this.height;
    document.body.classList.add('dev-dragging');
    const move = (ev) => this.setHeight(start + (startY - ev.clientY));
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      document.body.classList.remove('dev-dragging');
      localStorage.setItem('tachyon:dev-height', String(this.height));
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  setHeight(px) {
    this.height = Math.round(Math.max(160, Math.min(innerHeight * 0.85, px)));
    document.documentElement.style.setProperty('--dev-h', `${this.height}px`);
    this.env.onResize?.(this.height);
  }

  open(tab) {
    this.isOpen = true;
    document.body.classList.add('dev-open');
    this.attach(tab);
  }

  close() {
    this.isOpen = false;
    document.body.classList.remove('dev-open');
    this.highlight(null);
    this.stopPicking();
  }

  toggle(tab) {
    if (this.isOpen && this.target?.tab === tab) this.close();
    else this.open(tab);
  }

  /** Point the dev tools at a tab (call again after it navigates). */
  attach(tab) {
    if (!tab) return;
    let t = this.targets.get(tab);
    if (!t) this.targets.set(tab, (t = new Target(tab)));
    if (this.target && this.target !== t) this.target.listeners.clear();
    this.target = t;
    t.hook();
    t.listeners.clear();
    t.listeners.add((entry) => this.view === 'console' && this.appendLog(entry, true));
    this.selected = null;
    if (this.isOpen) this.show(this.view);
  }

  show(view) {
    this.view = view;
    this.stopPicking();
    this.highlight(null);
    for (const b of this.tabsEl.children) b.classList.toggle('on', b.dataset.view === view);
    this.toolsEl.replaceChildren();
    this.body.replaceChildren();
    this.body.className = `dev-body dev-${view}`;
    this.target?.hook();
    if (!this.target?.w) {
      this.body.append(h('div', { class: 'dev-empty' }, 'Open a page to inspect it.'));
      return;
    }
    this[`render_${view}`]();
  }

  tool(title, icon, onclick, cls = '') {
    const b = h('button', { class: `dev-icon ${cls}`, title, onclick }, svg(icon));
    this.toolsEl.append(b);
    return b;
  }

  // Console

  render_console() {
    const t = this.target;
    for (const [id, name] of [['all', 'All'], ['error', 'Errors'], ['warn', 'Warnings'], ['log', 'Logs']]) {
      this.toolsEl.append(
        h('button', { class: `dev-chip ${this.filter === id ? 'on' : ''}`, onclick: () => ((this.filter = id), this.show('console')) }, name),
      );
    }
    this.tool('Clear console', I.clear, () => {
      t.logs = [];
      this.show('console');
    });
    this.logEl = h('div', { class: 'dev-log' });
    for (const entry of t.logs) this.appendLog(entry, false);
    const input = h('textarea', { class: 'dev-input', rows: '1', spellcheck: 'false', placeholder: 'Run JavaScript in this page…' });
    const run = () => {
      const code = input.value;
      if (!code.trim()) return;
      input.value = '';
      grow();
      this.history = [code, ...this.history.filter((c) => c !== code)].slice(0, 100);
      localStorage.setItem('tachyon:dev-history', JSON.stringify(this.history));
      this.histPos = -1;
      this.evaluate(code);
    };
    const grow = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
    };
    input.addEventListener('input', grow);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        run();
      } else if (e.key === 'ArrowUp' && !input.value.slice(0, input.selectionStart).includes('\n')) {
        if (this.histPos + 1 < this.history.length) {
          e.preventDefault();
          input.value = this.history[++this.histPos];
          grow();
        }
      } else if (e.key === 'ArrowDown' && !input.value.slice(input.selectionEnd).includes('\n')) {
        if (this.histPos >= 0) {
          e.preventDefault();
          this.histPos--;
          input.value = this.histPos >= 0 ? this.history[this.histPos] : '';
          grow();
        }
      } else if (e.key === 'l' && e.ctrlKey) {
        e.preventDefault();
        t.logs = [];
        this.show('console');
      }
    });
    this.body.append(this.logEl, h('div', { class: 'dev-prompt' }, h('span', { class: 'dev-caret' }, '›'), input, h('button', { class: 'dev-icon', title: 'Run (Enter)', onclick: run }, svg(I.run))));
    this.logEl.scrollTop = this.logEl.scrollHeight;
    requestAnimationFrame(() => input.focus());
  }

  evaluate(code) {
    const t = this.target;
    const w = t.w;
    t.push({ level: 'input', args: [code], time: Date.now() });
    try {
      // The page's own eval, through Tachyon's rewriter, so `location` is the site's.
      if (this.selected) Object.defineProperty(w, '$0', { value: this.selected, configurable: true, writable: true });
      const run = typeof w.$tc$eval === 'function' ? w.$tc$eval : w.eval;
      const result = run(code);
      if (result && typeof result.then === 'function') {
        t.push({ level: 'result', args: [result], time: Date.now(), pending: true });
        result.then(
          (v) => t.push({ level: 'result', args: [v], time: Date.now(), resolved: true }),
          (e) => t.push({ level: 'error', args: ['Uncaught (in promise)', e], time: Date.now() }),
        );
      } else t.push({ level: 'result', args: [result], time: Date.now() });
    } catch (e) {
      t.push({ level: 'error', args: [e], time: Date.now() });
    }
  }

  appendLog(entry, live) {
    if (!this.logEl) return;
    const f = this.filter;
    if (f !== 'all' && !(f === entry.level || (f === 'log' && ['log', 'info', 'debug', 'input', 'result'].includes(entry.level)))) return;
    const stick = this.logEl.scrollTop + this.logEl.clientHeight >= this.logEl.scrollHeight - 8;
    let row;
    if (entry.level === 'nav') {
      row = h('div', { class: 'dev-entry nav' }, `Navigated to ${entry.args[0] || 'a new page'}`);
    } else if (entry.level === 'input') {
      row = h('div', { class: 'dev-entry input' }, h('span', { class: 'dev-gut' }, '›'), h('pre', { class: 'dev-code' }, entry.args[0]));
    } else {
      const gut = entry.level === 'result' ? '‹' : '';
      const parts = entry.args.map((a, i) => (typeof a === 'string' && entry.level !== 'result' && i === 0 ? h('span', { class: 'v-text' }, a) : this.value(a, entry.level === 'result')));
      row = h('div', { class: `dev-entry ${entry.level}` }, h('span', { class: 'dev-gut' }, gut), h('div', { class: 'dev-args' }, parts));
    }
    if (live) row.classList.add('fresh');
    this.logEl.append(row);
    if (stick || entry.level === 'input' || entry.level === 'result') this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  /** A value, the way a console shows it: primitives inline, objects expandable. */
  value(v, top = false, depth = 0) {
    const w = this.target?.w;
    if (v === null) return h('span', { class: 'v-null' }, 'null');
    if (v === undefined) return h('span', { class: 'v-null' }, 'undefined');
    switch (typeof v) {
      case 'string':
        return h('span', { class: 'v-string' }, top || depth ? JSON.stringify(v) : v);
      case 'number':
      case 'bigint':
        return h('span', { class: 'v-number' }, typeof v === 'bigint' ? `${v}n` : String(v));
      case 'boolean':
        return h('span', { class: 'v-bool' }, String(v));
      case 'symbol':
        return h('span', { class: 'v-symbol' }, v.toString());
      case 'function':
        return h('span', { class: 'v-fn' }, `ƒ ${v.name || 'anonymous'}()`);
    }
    try {
      if (w && v instanceof w.Node) return this.nodeLink(v);
      if (v instanceof Error || (w && v instanceof w.Error) || (v && typeof v.stack === 'string' && 'message' in v)) {
        return h('span', { class: 'v-error' }, String(v.stack || `${v.name}: ${v.message}`));
      }
    } catch {}
    return this.objectTree(v, depth);
  }

  objectTree(v, depth) {
    let keys = [];
    let label;
    try {
      const isArr = Array.isArray(v);
      keys = Object.keys(v);
      const ctor = v.constructor?.name;
      if (isArr) label = `Array(${v.length})`;
      else if (v instanceof Map || v?.[Symbol.toStringTag] === 'Map') label = `Map(${v.size})`;
      else if (v instanceof Set || v?.[Symbol.toStringTag] === 'Set') label = `Set(${v.size})`;
      else label = ctor && ctor !== 'Object' ? ctor : '';
      const preview = (isArr ? v.slice(0, 5).map((x) => this.short(x)) : keys.slice(0, 4).map((k) => `${k}: ${this.short(v[k])}`)).join(', ');
      const more = (isArr ? v.length : keys.length) > (isArr ? 5 : 4) ? ', …' : '';
      label = `${label}${label ? ' ' : ''}${isArr ? `[${preview}${more}]` : `{${preview}${more}}`}`;
    } catch {
      label = Object.prototype.toString.call(v);
    }
    const d = h('details', { class: 'v-obj' }, h('summary', {}, label));
    d.addEventListener(
      'toggle',
      () => {
        if (!d.open || d.dataset.filled) return;
        d.dataset.filled = '1';
        const list = h('div', { class: 'v-props' });
        let entries = [];
        try {
          if (v instanceof Map || v?.[Symbol.toStringTag] === 'Map') entries = [...v.entries()].map(([k, x], i) => [`${this.short(k)} →`, x]);
          else if (v instanceof Set || v?.[Symbol.toStringTag] === 'Set') entries = [...v].map((x, i) => [String(i), x]);
          else entries = Object.getOwnPropertyNames(v).map((k) => [k, (() => { try { return v[k]; } catch (e) { return e; } })()]);
          const proto = Object.getPrototypeOf(v);
          if (proto && proto !== Object.prototype && proto !== Array.prototype && depth < 6) entries.push(['[[Prototype]]', proto]);
        } catch (e) {
          entries = [['error', e]];
        }
        for (const [k, x] of entries.slice(0, 300)) {
          list.append(h('div', { class: 'v-prop' }, h('span', { class: 'v-key' }, `${k}: `), depth > 8 ? h('span', {}, '…') : this.value(x, false, depth + 1)));
        }
        if (entries.length > 300) list.append(h('div', { class: 'v-null' }, `… ${entries.length - 300} more`));
        d.append(list);
      },
      { once: false },
    );
    return d;
  }

  short(x) {
    if (x === null) return 'null';
    switch (typeof x) {
      case 'string':
        return JSON.stringify(x.length > 30 ? x.slice(0, 30) + '…' : x);
      case 'function':
        return 'ƒ';
      case 'object':
        return Array.isArray(x) ? `Array(${x.length})` : x?.nodeType ? `<${(x.nodeName || '').toLowerCase()}>` : '{…}';
      default:
        return String(x);
    }
  }

  nodeLink(node) {
    const name = node.nodeType === 1 ? this.tagLabel(node) : node.nodeType === 3 ? JSON.stringify(node.data.slice(0, 60)) : node.nodeName;
    return h(
      'span',
      {
        class: 'v-node',
        onmouseenter: () => node.nodeType === 1 && this.highlight(node),
        onmouseleave: () => this.highlight(null),
        onclick: () => {
          this.selected = node.nodeType === 1 ? node : node.parentElement;
          this.show('elements');
        },
      },
      name,
    );
  }

  tagLabel(el) {
    let s = el.localName;
    if (el.id) s += `#${el.id}`;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
    if (cls.length) s += '.' + cls.join('.');
    return s;
  }

  // Elements

  render_elements() {
    const w = this.target.w;
    const pick = this.tool('Select an element in the page', I.pick, () => (this.picking ? this.stopPicking() : this.startPicking(pick)));
    this.tool('Refresh', I.refresh, () => this.show('elements'));
    this.treeEl = h('div', { class: 'dev-tree' });
    this.sideEl = h('aside', { class: 'dev-side' });
    this.body.append(this.treeEl, this.sideEl);
    const root = w.document.documentElement;
    if (!root) return;
    // Open the path to the selected element (or body).
    const want = this.selected && this.selected.ownerDocument === w.document ? this.selected : w.document.body;
    const path = new Set();
    for (let n = want; n; n = n.parentElement) path.add(n);
    this.treeEl.append(this.treeNode(root, 0, path));
    this.select(want, false);
  }

  treeNode(node, depth, openPath) {
    if (node.nodeType === 3) {
      const text = node.data.trim();
      if (!text) return null;
      return h('div', { class: 't-text', style: `--d:${depth}` }, text.length > 200 ? text.slice(0, 200) + '…' : text);
    }
    if (node.nodeType === 8) return h('div', { class: 't-comment', style: `--d:${depth}` }, `<!-- ${node.data.trim().slice(0, 120)} -->`);
    if (node.nodeType !== 1) return null;
    const el = node;
    const kids = [...el.childNodes].filter((c) => c.nodeType === 1 || (c.nodeType === 3 && c.data.trim()) || c.nodeType === 8);
    const open = openPath?.has(el);
    const attrs = [...el.attributes].slice(0, 12).map((a) => [' ', h('span', { class: 't-attr' }, a.name), a.value !== '' ? ['=', h('span', { class: 't-val' }, `"${a.value.length > 80 ? a.value.slice(0, 80) + '…' : a.value}"`)] : '']);
    const line = h(
      'div',
      { class: 't-line', style: `--d:${depth}` },
      kids.length ? h('span', { class: `t-caret ${open ? 'open' : ''}` }, '▸') : h('span', { class: 't-caret none' }),
      h('span', { class: 't-tag' }, '<', h('span', { class: 't-name' }, el.localName), attrs, kids.length ? '>' : ' />'),
    );
    const wrap = h('div', { class: 't-node' }, line);
    const childBox = h('div', { class: 't-kids' });
    const fill = () => {
      if (childBox.dataset.filled) return;
      childBox.dataset.filled = '1';
      for (const c of kids.slice(0, 500)) {
        const n = this.treeNode(c, depth + 1, openPath);
        if (n) childBox.append(n);
      }
    };
    if (open) fill();
    else childBox.hidden = true;
    line.addEventListener('click', (e) => {
      if (e.target.classList.contains('t-caret') && kids.length) {
        const caret = e.target;
        fill();
        childBox.hidden = !childBox.hidden;
        caret.classList.toggle('open', !childBox.hidden);
        return;
      }
      this.select(el, false);
    });
    line.addEventListener('mouseenter', () => this.highlight(el));
    line.addEventListener('mouseleave', () => this.highlight(this.picking ? null : null));
    line._el = el;
    wrap.append(childBox);
    return wrap;
  }

  select(el, scroll = true) {
    this.selected = el;
    if (!this.treeEl) return;
    for (const l of this.treeEl.querySelectorAll('.t-line.sel')) l.classList.remove('sel');
    const line = [...this.treeEl.querySelectorAll('.t-line')].find((l) => l._el === el);
    if (line) {
      line.classList.add('sel');
      if (scroll) line.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    this.renderSide(el);
  }

  renderSide(el) {
    if (!this.sideEl || !el) return;
    const w = this.target.w;
    const cs = w.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const props = ['display', 'position', 'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'margin', 'padding', 'border', 'z-index', 'opacity'];
    this.sideEl.replaceChildren(
      h('div', { class: 's-title' }, this.tagLabel(el)),
      h('div', { class: 's-size' }, `${Math.round(r.width)} × ${Math.round(r.height)}`),
      h('h4', {}, 'Attributes'),
      el.attributes.length
        ? h('div', { class: 's-list' }, [...el.attributes].map((a) => h('div', { class: 's-row' }, h('span', { class: 't-attr' }, a.name), h('span', { class: 't-val' }, a.value))))
        : h('div', { class: 's-none' }, 'None'),
      h('h4', {}, 'Computed'),
      h('div', { class: 's-list' }, props.map((p) => h('div', { class: 's-row' }, h('span', { class: 's-key' }, p), h('span', { class: 's-v' }, cs.getPropertyValue(p))))),
      h('button', { class: 'dev-chip', onclick: () => { this.show('console'); this.target.push({ level: 'result', args: [el], time: Date.now() }); } }, 'Log to console'),
    );
  }

  highlight(el) {
    const o = this.overlay;
    const frame = this.target?.tab.frame?.iframe;
    if (!el || !frame || !el.getBoundingClientRect) {
      o.classList.remove('on');
      return;
    }
    const f = frame.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    Object.assign(o.style, { left: `${f.left + r.left}px`, top: `${f.top + r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    o.firstChild.textContent = `${this.tagLabel(el)}  ${Math.round(r.width)} × ${Math.round(r.height)}`;
    o.classList.toggle('below', r.top < 28);
    o.classList.add('on');
  }

  startPicking(button) {
    const w = this.target.w;
    this.picking = true;
    button.classList.add('on');
    const move = (e) => this.highlight(e.target);
    const click = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.selected = e.target;
      this.stopPicking();
      this.show('elements');
    };
    w.document.addEventListener('mousemove', move, true);
    w.document.addEventListener('click', click, true);
    this.unpick = () => {
      w.document.removeEventListener('mousemove', move, true);
      w.document.removeEventListener('click', click, true);
      button.classList.remove('on');
    };
  }

  stopPicking() {
    if (!this.picking) return;
    this.picking = false;
    this.unpick?.();
    this.highlight(null);
  }

  // Network

  render_network() {
    const w = this.target.w;
    this.tool('Clear', I.clear, () => {
      w.performance.clearResourceTimings();
      this.show('network');
    });
    const head = h('div', { class: 'n-row n-head' }, ['Name', 'Status', 'Type', 'Size', 'Time'].map((c) => h('span', {}, c)));
    const list = h('div', { class: 'n-list' });
    const detail = h('aside', { class: 'n-detail' }, h('div', { class: 's-none' }, 'Select a request'));
    this.body.append(h('div', { class: 'n-table' }, head, list), detail);
    const add = (e) => {
      // Tachyon's own files (tachyon.js and friends) are not the site's.
      if (!this.env.decode(e.name) && new URL(e.name, location.href).origin === location.origin) return;
      const site = this.env.decode(e.name) ?? e.name;
      let u;
      try {
        u = new URL(site);
      } catch {
        return;
      }
      const name = u.pathname.split('/').filter(Boolean).pop() || u.host;
      const status = e.responseStatus || (e.transferSize === 0 && e.decodedBodySize === 0 ? '' : 200);
      const size = e.encodedBodySize || e.decodedBodySize || 0;
      const row = h(
        'div',
        { class: `n-row ${status >= 400 ? 'bad' : ''}`, onclick: () => pickRow(row, e, site) },
        h('span', { class: 'n-name', title: site }, h('b', {}, name), h('small', {}, u.host)),
        h('span', {}, String(status || '—')),
        h('span', {}, e.initiatorType || e.entryType),
        h('span', {}, fmtSize(size)),
        h('span', {}, `${Math.round(e.duration)} ms`),
      );
      list.append(row);
    };
    const pickRow = (row, e, site) => {
      for (const r of list.querySelectorAll('.on')) r.classList.remove('on');
      row.classList.add('on');
      const t = (a, b) => (e[a] && e[b] ? `${Math.round(e[b] - e[a])} ms` : '—');
      detail.replaceChildren(
        h('div', { class: 's-title' }, site),
        h('h4', {}, 'Timing'),
        h('div', { class: 's-list' }, [
          ['Started', `${Math.round(e.startTime)} ms`],
          ['Waiting', t('requestStart', 'responseStart')],
          ['Download', t('responseStart', 'responseEnd')],
          ['Total', `${Math.round(e.duration)} ms`],
        ].map(([k, v]) => h('div', { class: 's-row' }, h('span', { class: 's-key' }, k), h('span', { class: 's-v' }, v)))),
        h('h4', {}, 'Response'),
        h('div', { class: 's-list' }, [
          ['Status', String(e.responseStatus || '—')],
          ['Type', e.initiatorType || e.entryType],
          ['Protocol', e.nextHopProtocol || '—'],
          ['Size', fmtSize(e.encodedBodySize || 0)],
          ['Decoded', fmtSize(e.decodedBodySize || 0)],
        ].map(([k, v]) => h('div', { class: 's-row' }, h('span', { class: 's-key' }, k), h('span', { class: 's-v' }, v)))),
      );
    };
    for (const e of w.performance.getEntriesByType('navigation')) add(e);
    for (const e of w.performance.getEntriesByType('resource')) add(e);
    try {
      this.netObserver?.disconnect();
      this.netObserver = new w.PerformanceObserver((l) => {
        if (this.view !== 'network') return;
        const stick = list.scrollTop + list.clientHeight >= list.scrollHeight - 8;
        l.getEntries().forEach(add);
        if (stick) list.scrollTop = list.scrollHeight;
      });
      this.netObserver.observe({ type: 'resource', buffered: false });
    } catch {}
  }

  // Storage

  async render_storage() {
    const w = this.target.w;
    const host = (() => {
      try {
        return new URL(this.target.tab.url).hostname;
      } catch {
        return '';
      }
    })();
    this.tool('Refresh', I.refresh, () => this.show('storage'));
    const section = (title, rows, remove) =>
      h(
        'section',
        { class: 'st-section' },
        h('h4', {}, title, h('small', {}, String(rows.length))),
        rows.length
          ? h(
              'div',
              { class: 'st-table' },
              rows.map(([k, v, extra]) =>
                h(
                  'div',
                  { class: 'st-row' },
                  h('span', { class: 'st-key', title: k }, k),
                  h('span', { class: 'st-val', title: v }, v),
                  extra ? h('span', { class: 'st-extra' }, extra) : h('span'),
                  remove ? h('button', { class: 'dev-icon', title: 'Delete', onclick: async () => (await remove(k), this.show('storage')) }, svg(I.trash)) : h('span'),
                ),
              ),
            )
          : h('div', { class: 's-none' }, 'Empty'),
      );
    const kv = (store) => {
      try {
        return Object.keys(store).map((k) => [k, String(store.getItem(k))]);
      } catch {
        return [];
      }
    };
    let cookies = [];
    try {
      cookies = (await this.env.cookies(host)).map((c) => [c.name, c.value, [c.domain, c.path, c.httpOnly ? 'HttpOnly' : '', c.secure ? 'Secure' : ''].filter(Boolean).join(' · ')]);
    } catch {}
    if (this.view !== 'storage') return;
    this.body.append(
      section('Cookies', cookies, (name) => {
        w.document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
      }),
      section('Local storage', kv(w.localStorage), (k) => w.localStorage.removeItem(k)),
      section('Session storage', kv(w.sessionStorage), (k) => w.sessionStorage.removeItem(k)),
    );
  }
}

function fmtSize(n) {
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} kB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
