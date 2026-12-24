// The app server (server/): accounts, profiles, synced data, chat, AI, YouTube and Music.

export class Api {
  constructor(base) {
    this.base = (base || '').replace(/\/$/, '');
    this.token = localStorage.getItem('tachyon:token') || '';
    this.me = JSON.parse(localStorage.getItem('tachyon:me') || 'null');
    this.listeners = new Set();
    // Where ordinary requests to the server are blocked, everything goes over one WebSocket instead.
    this.mode = localStorage.getItem('tachyon:api-mode') === 'socket' ? 'socket' : 'http';
    this.calls = new Map();
    this.seq = 0;
  }

  /** fetch() to the app server. Some networks (school filters) send ordinary requests to a block page
   * but can't touch WebSockets; there the same requests travel over one socket (server/wsapi.mjs),
   * answered by the same handlers. */
  async fetch(path, init = {}) {
    if (this.mode !== 'socket') {
      try {
        return await fetch(this.base + path, init);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        this.mode = 'socket';
        localStorage.setItem('tachyon:api-mode', 'socket');
      }
    }
    return this.socketFetch(path, init);
  }
  socket() {
    if (this.ws && this.ws.readyState <= 1) return this.wsOpen;
    const ws = (this.ws = new WebSocket(`${this.base.replace(/^http/, 'ws')}/api/ws`));
    this.wsOpen = new Promise((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new TypeError('Could not reach the app server'));
    });
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      const c = this.calls.get(m.i);
      if (!c) return;
      if (m.s) c.head(m);
      if (m.d) {
        const bin = atob(m.d);
        const bytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        try {
          c.ctrl.enqueue(bytes);
        } catch {}
      }
      if (m.e) {
        this.calls.delete(m.i);
        try {
          c.ctrl.close();
        } catch {}
      }
    };
    ws.onclose = () => {
      for (const c of this.calls.values()) c.fail(new TypeError('The connection to the app server dropped'));
      this.calls.clear();
    };
    return this.wsOpen;
  }
  async socketFetch(path, { method = 'GET', headers = {}, body, signal } = {}) {
    await this.socket();
    const i = ++this.seq;
    let b;
    if (body != null) {
      const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(await new Response(body).arrayBuffer());
      let bin = '';
      for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
      b = btoa(bin);
    }
    const call = {};
    const stream = new ReadableStream({
      start: (ctrl) => (call.ctrl = ctrl),
      cancel: () => (this.calls.delete(i), this.ws?.send(JSON.stringify({ i, x: 1 }))),
    });
    const head = new Promise((resolve, reject) => {
      call.head = resolve;
      call.fail = (e) => (reject(e), call.ctrl.error(e));
    });
    this.calls.set(i, call);
    signal?.addEventListener('abort', () => {
      this.calls.delete(i);
      this.ws?.send(JSON.stringify({ i, x: 1 }));
      call.fail(new DOMException('Aborted', 'AbortError'));
    });
    this.ws.send(JSON.stringify({ i, m: method, p: path, h: headers, b }));
    const h = await head;
    return new Response(stream, { status: h.s, headers: h.h });
  }

  get ready() {
    return !!this.base;
  }
  get signedIn() {
    return !!(this.token && this.me);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  setSession(token, me) {
    this.token = token || '';
    this.me = me || null;
    if (token) localStorage.setItem('tachyon:token', token);
    else localStorage.removeItem('tachyon:token');
    if (me) localStorage.setItem('tachyon:me', JSON.stringify(me));
    else localStorage.removeItem('tachyon:me');
    for (const fn of this.listeners) fn(this.me);
  }

  async req(path, { method = 'GET', body, signal } = {}) {
    if (!this.base) throw new Error('Add an app server in Settings → Connection');
    const headers = {};
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let r;
    try {
      r = await this.fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error('Could not reach the app server');
    }
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && this.token && !path.startsWith('/api/auth/')) this.setSession('', null);
    if (!r.ok) throw Object.assign(new Error(data.error || `Request failed (${r.status})`), { status: r.status });
    return data;
  }
  get = (path, opts) => this.req(path, opts);
  post = (path, body, opts) => this.req(path, { ...opts, method: 'POST', body: body ?? {} });
  put = (path, body, opts) => this.req(path, { ...opts, method: 'PUT', body });

  // Accounts

  async signup(username, password, invite) {
    const r = await this.post('/api/auth/signup', { username, password, invite });
    this.setSession(r.token, r.profile);
    return r.profile;
  }
  async login(username, password) {
    const r = await this.post('/api/auth/login', { username, password });
    this.setSession(r.token, r.profile);
    return r.profile;
  }
  async logout() {
    await this.post('/api/auth/logout').catch(() => {});
    this.setSession('', null);
  }
  async refresh() {
    if (!this.token || !this.base) return null;
    try {
      const r = await this.get('/api/me');
      this.setSession(this.token, r.profile);
      return r.profile;
    } catch {
      return this.me;
    }
  }
  async saveProfile(changes) {
    const r = await this.put('/api/me/profile', changes);
    this.setSession(this.token, r.profile);
    return r.profile;
  }

  /** Per-account data (settings, shortcuts, playlists, notes, ai, games); local-only when signed out. */
  async load(key) {
    if (this.signedIn) {
      try {
        const r = await this.get(`/api/me/data/${key}`);
        if (r.value != null) localStorage.setItem(`tachyon:data:${key}`, JSON.stringify(r.value));
        return r.value;
      } catch {}
    }
    return JSON.parse(localStorage.getItem(`tachyon:data:${key}`) || 'null');
  }
  save(key, value) {
    localStorage.setItem(`tachyon:data:${key}`, JSON.stringify(value));
    if (!this.signedIn) return Promise.resolve();
    clearTimeout((this.saveTimers ??= {})[key]);
    return new Promise((resolve) => {
      this.saveTimers[key] = setTimeout(() => this.put(`/api/me/data/${key}`, { value }).catch(() => {}).then(resolve), 600);
    });
  }

  // AI

  async aiStatus() {
    try {
      return await this.get('/api/ai/status');
    } catch {
      return { available: false };
    }
  }
  /** Streams an answer: calls onText with the whole text so far. Resolves with the final text. */
  async stream(task, messages, { context, onText, signal } = {}) {
    if (!this.signedIn) throw new Error('Sign in to use Tachyon AI');
    const r = await this.fetch('/api/ai/stream', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ task, messages, context }),
      signal,
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `AI failed (${r.status})`);
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 2);
        if (!line.startsWith('data:')) continue;
        const ev = JSON.parse(line.slice(5));
        if (ev.error) throw new Error(ev.error);
        if (ev.t) {
          text += ev.t;
          onText?.(text);
        }
      }
    }
    return text;
  }
  async complete(task, messages, context) {
    if (!this.signedIn) throw new Error('Sign in to use Tachyon AI');
    return (await this.post('/api/ai/complete', { task, messages, context })).text;
  }

  // Chat: a WebSocket, or HTTPS long-polling where WebSockets are blocked. Same events either way.

  live(onEvent) {
    let ws = null;
    let stopped = false;
    let seq = 0;
    let polling = false;
    let poller = null;
    const handle = (e) => {
      if (e.seq) seq = Math.max(seq, e.seq);
      onEvent(e);
    };
    const poll = async () => {
      polling = true;
      while (!stopped) {
        poller = new AbortController();
        try {
          const r = await this.get(`/api/chat/poll?since=${seq}`, { signal: poller.signal });
          if (r.seq) seq = Math.max(seq, r.seq);
          for (const e of r.events) handle(e);
        } catch (e) {
          if (stopped) return;
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    };
    const open = () => {
      const url = `${this.base.replace(/^http/, 'ws')}/api/chat/ws?token=${encodeURIComponent(this.token)}`;
      let opened = false;
      try {
        ws = new WebSocket(url);
      } catch {
        return poll();
      }
      ws.onopen = () => (opened = true);
      ws.onmessage = (m) => handle(JSON.parse(m.data));
      ws.onclose = () => {
        if (stopped) return;
        if (!opened) return poll();
        setTimeout(open, 2000);
      };
    };
    open();
    return {
      send: (msg) => {
        if (ws?.readyState === 1 && !polling) return ws.send(JSON.stringify(msg)), true;
        return false;
      },
      get mode() {
        return polling ? 'https' : 'websocket';
      },
      close: () => {
        stopped = true;
        ws?.close();
        poller?.abort();
      },
    };
  }
}
