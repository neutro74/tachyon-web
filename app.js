import { Background } from './bg.js';
import { $, el, icon, ICONS, contextMenu, closeMenu, toast, morph, flip, slideIndicator, dialog } from './ui.js';
import { DevTools } from './devtools.js';
import { Cloak, CLOAK_DEFAULTS, PRESETS } from './cloak.js';
import { Api } from './api.js';
import { APPS, appById, appIcon, parseAppUrl } from './apps/index.js';
import { avatar, errorBox, setMediaApi, setMediaBase, spinner } from './apps/common.js';

// Settings

const SEARCH = {
  duckduckgo: ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'],
  google: ['Google', 'https://www.google.com/search?q=%s'],
  bing: ['Bing', 'https://www.bing.com/search?q=%s'],
  brave: ['Brave', 'https://search.brave.com/search?q=%s'],
  startpage: ['Startpage', 'https://www.startpage.com/do/search?q=%s'],
};
const ACCENTS = ['', '#7aa2ff', '#3ddc97', '#ffb21f', '#ff5d8f', '#b48cff'];
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const CONFIG = window.TACHYON_CONFIG || {};
// The built-in ways to reach the relay and the app server, fastest first (OpenTunnel, then Funnel).
const RELAYS = CONFIG.relays || (CONFIG.relay ? [CONFIG.relay] : []);
const SERVERS = CONFIG.servers || (CONFIG.server ? [CONFIG.server] : []);
/** The first route in the list that answers its health check. The first route gets plenty of time (a
 * tunnel's first connection can be slow); a later one is used only if the ones before it fail. */
async function pickRoute(list, health) {
  if (list.length < 2) return list[0] || '';
  const probe = (u, ms) =>
    // no-cors: any answer counts (the relay's health check sends no CORS headers).
    fetch(health(u), { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(ms) }).then(
      () => true,
      () => false,
    );
  for (const [i, u] of list.entries()) if (await probe(u, i === 0 ? 10000 : 5000)) return u;
  return list[0];
}
const [autoRelay, autoServer] = await Promise.all([
  pickRoute(RELAYS, (u) => `${u.replace(/^ws/, 'http')}/health`),
  pickRoute(SERVERS, (u) => `${u}/api/health`),
]);
const DEFAULTS = {
  theme: 'dark',
  background: 'stars',
  speed: 1,
  accent: '',
  motion: 'full',
  pauseWhileBrowsing: true,
  search: 'duckduckgo',
  restoreTabs: true,
  showShortcuts: true,
  shortcuts: [],
  lock: '',
  relay: autoRelay || (local ? 'ws://127.0.0.1:8791/tachyon' : ''),
  key: CONFIG.key ?? (local ? 'dev' : ''),
  transport: 'auto',
  server: autoServer || (local ? 'http://127.0.0.1:8793' : ''),
};
const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('tachyon:settings') || '{}') };
if (settings.background === 'aurora') settings.background = 'ocean'; // Aurora was removed
// A blank connection setting (saved before this build knew its servers) takes the built-in one, and
// a built-in route is swapped for whichever built-in route answered fastest just now. Routes someone
// typed in themselves are kept.
for (const k of ['relay', 'key', 'server']) if (!settings[k] && DEFAULTS[k]) settings[k] = DEFAULTS[k];
if (RELAYS.includes(settings.relay) || /homelab\.tail40e4e3\.ts\.net\/tachyon$/.test(settings.relay)) settings.relay = DEFAULTS.relay;
if (SERVERS.includes(settings.server) || /homelab\.tail40e4e3\.ts\.net\/tachyon\/app$/.test(settings.server)) settings.server = DEFAULTS.server;
settings.cloak = { ...CLOAK_DEFAULTS, ...(settings.cloak || {}) };

const cloak = new Cloak({
  get: () => settings.cloak,
  // Preset icons are fetched through the relay (no CORS, no direct request) and kept as data: URLs.
  async fetchIcon(url) {
    if (!proxy) return null;
    const r = await proxy.fetch(url);
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!blob.size) return null;
    return new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => resolve(null);
      fr.readAsDataURL(blob);
    });
  },
});
// Settings that follow your account between browsers (the connection and lock stay per browser).
const SYNCED = ['theme', 'background', 'speed', 'accent', 'motion', 'pauseWhileBrowsing', 'search', 'restoreTabs', 'showShortcuts', 'shortcuts', 'cloak'];
const save = () => {
  localStorage.setItem('tachyon:settings', JSON.stringify(settings));
  if (api.signedIn) api.save('settings', Object.fromEntries(SYNCED.map((k) => [k, settings[k]])));
};
const api = new Api(settings.server);
setMediaBase(settings.server);
setMediaApi(api);
async function pullSettings() {
  const v = await api.load('settings');
  if (!v) return save();
  for (const k of SYNCED) if (k in v) settings[k] = k === 'cloak' ? { ...CLOAK_DEFAULTS, ...v[k] } : v[k];
  localStorage.setItem('tachyon:settings', JSON.stringify(settings));
  apply();
  cloak.apply();
  if (document.body.classList.contains('settings')) renderSettings();
}
let wasSignedIn = api.signedIn;
api.onChange(() => {
  if (api.signedIn && !wasSignedIn) pullSettings();
  if (api.signedIn !== wasSignedIn) listen();
  wasSignedIn = api.signedIn;
  renderAccount();
});

// Announcements from an admin reach everyone who is signed in.
let live = null;
function listen() {
  live?.close();
  live = api.signedIn ? api.live((e) => e.t === 'announce' && notice(e.text, e.from)) : null;
}
function notice(text, from, { action, stay = false } = {}) {
  const n = el(
    'div',
    { class: 'notice', role: 'status' },
    el('div', { class: 'notice-from' }, from === null ? 'Tachyon' : from ? `Announcement from ${from}` : 'Announcement'),
    el('div', { class: 'notice-text' }, text),
    action ? el('button', { class: 'button primary notice-action', onclick: action[1] }, action[0]) : '',
    el('button', { class: 'icon', title: 'Dismiss', onclick: () => gone() }, icon(ICONS.close)),
  );
  const gone = () => (n.classList.remove('on'), setTimeout(() => n.remove(), 400));
  document.body.append(n);
  requestAnimationFrame(() => n.classList.add('on'));
  if (!stay) setTimeout(gone, 12000);
  return gone;
}

// Versions: ask the relay which build is newest (OpenTunnel first; it works everywhere). Remember it for
// the permanent link's page, and say so when this page is behind.
const thisVersion = Number(location.pathname.match(/\/v(\d+)\//)?.[1]) || 0;
let toldVersion = 0;
async function checkVersion() {
  for (const relay of RELAYS) {
    try {
      const r = await fetch(`${relay.replace(/^ws/, 'http')}/latest`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (typeof j?.url !== 'string' || new URL(j.url).origin !== location.origin) continue;
      localStorage.setItem('tachyon:latest-url', j.url);
      const latest = Number(j.version?.slice(1)) || 0;
      if (thisVersion && latest > thisVersion && latest !== toldVersion) {
        toldVersion = latest;
        notice(`Tachyon ${j.version} is out. Reload to get the newest version.`, null, { stay: true, action: ['Reload', () => (persist(), location.replace(j.url + location.search))] });
      }
      return;
    } catch {}
  }
}

const bg = new Background($('#bg'));

function apply() {
  const root = document.documentElement;
  const theme = settings.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : settings.theme;
  root.dataset.theme = theme;
  root.dataset.motion = settings.motion === 'reduced' ? 'reduced' : 'full';
  if (settings.accent) root.style.setProperty('--accent', settings.accent);
  else root.style.removeProperty('--accent');
  const kind = settings.motion === 'reduced' ? 'none' : settings.background;
  if (kind !== bg.kind) {
    // Fade out, switch, fade back in.
    const canvas = $('#bg');
    canvas.classList.add('switching');
    setTimeout(() => {
      bg.set(kind, Number(settings.speed));
      pauseBackground();
      canvas.classList.remove('switching');
    }, bg.kind === 'none' ? 0 : 380);
  } else {
    bg.speed = Number(settings.speed);
    pauseBackground();
  }
  if (proxy) proxy.options.search = SEARCH[settings.search][1];
  if ($('#shortcuts')) renderShortcuts();
}
function pauseBackground() {
  if (settings.pauseWhileBrowsing && document.body.classList.contains('site')) bg.stop();
  else if (!document.hidden) bg.start();
}
document.addEventListener('visibilitychange', () => (document.hidden ? bg.stop() : pauseBackground()));
matchMedia('(prefers-color-scheme: light)').addEventListener('change', apply);

// Proxy

let proxy = null;
async function connect() {
  if (!settings.relay) {
    status('down');
    openSettings();
    toast('Add your relay to start browsing');
    return;
  }
  try {
    proxy = await Tachyon.start({ relay: settings.relay, key: await relayKey(), transport: settings.transport, search: SEARCH[settings.search][1] });
    // The service worker serves Tachyon cross-origin isolated (proxied pages need SharedArrayBuffer
    // for synchronous XHR). A version's first visit loads before the worker is in charge: reload once.
    if (!self.crossOriginIsolated && navigator.serviceWorker?.controller) {
      if (!sessionStorage.getItem('tachyon:isolate')) {
        sessionStorage.setItem('tachyon:isolate', '1');
        location.reload();
        return;
      }
    } else sessionStorage.removeItem('tachyon:isolate');
    proxy.on('newtab', ({ url }) => newTab(url));
    proxy.on('transport', (m) => status(m));
    refreshStatus();
    setInterval(refreshStatus, 15000);
  } catch (e) {
    status('down');
    toast(e.message);
  }
}
/** The relay only serves signed-in accounts: it takes a ticket the app server signs (good for a week,
 * renewed when it has under three days left). Without an app server that issues them, the key from
 * Settings is used (local development). */
async function relayKey() {
  if (!api.ready || !api.signedIn) return settings.key;
  try {
    const cached = JSON.parse(localStorage.getItem('tachyon:ticket') || 'null');
    if (cached?.user === api.me?.username && cached.expires - Date.now() > 3 * 86400000) return cached.ticket;
    const t = await api.post('/api/relay/ticket');
    localStorage.setItem('tachyon:ticket', JSON.stringify({ ...t, user: api.me?.username }));
    return t.ticket;
  } catch {
    return settings.key;
  }
}

/** Tachyon is invite-only: until someone signs in, there is only the sign-in screen. */
async function gate() {
  if (!CONFIG.requireAccount || !api.ready) return;
  if (api.signedIn) await api.refresh();
  if (api.signedIn) return;
  hideSplash();
  document.body.classList.add('gated');
  const { signInForm } = await import('./apps/common.js');
  const banner = $('#banner').cloneNode(true);
  banner.removeAttribute('id');
  const box = el('div', { id: 'gate' }, el('div', { class: 'gate-mark' }, banner), signInForm(api, { title: 'Sign in', text: 'Tachyon is invite-only. Ask for an invite code to make an account.', toast, invites: true }));
  document.body.append(box);
  requestAnimationFrame(() => box.classList.add('on'));
  await new Promise((resolve) => {
    const off = api.onChange(() => api.signedIn && (off(), resolve()));
  });
  box.classList.remove('on');
  document.body.classList.remove('gated');
  setTimeout(() => box.remove(), 400);
}

async function refreshStatus() {
  try {
    status((await proxy.status()).mode);
  } catch {
    status('down');
  }
}
let connection = 'Connecting…';
function status(mode) {
  connection = mode === 'ws' ? 'Connected · WebSocket' : mode === 'http' ? 'Connected · HTTPS (WebSockets blocked here)' : 'Not connected';
  const t = document.querySelector('#connection');
  if (t) t.textContent = connection;
}

// Tabs

const tabs = [];
let active = null;

// Tab groups and recently closed tabs

const GROUP_COLORS = { grey: '#9aa0a6', blue: '#7aa2ff', red: '#ff6b6b', yellow: '#ffc145', green: '#3ddc97', pink: '#ff5d8f', purple: '#b48cff', cyan: '#4fd8ff' };
const groups = [];
let closedTabs = JSON.parse(localStorage.getItem('tachyon:closed') || '[]');

function makeGroup({ id, name = '', color, collapsed = false } = {}) {
  const used = new Set(groups.map((g) => g.color));
  const g = {
    id: id || Math.random().toString(36).slice(2, 9),
    name,
    color: color || Object.keys(GROUP_COLORS).find((c) => !used.has(c)) || 'grey',
    collapsed,
  };
  g.chip = el('button', { class: 'group-chip enter', onclick: () => toggleGroup(g), oncontextmenu: (e) => (e.preventDefault(), groupMenu(e, g)) });
  groups.push(g);
  paintGroup(g);
  requestAnimationFrame(() => requestAnimationFrame(() => g.chip.classList.remove('enter')));
  return g;
}
function paintGroup(g) {
  g.chip.style.setProperty('--g', GROUP_COLORS[g.color]);
  g.chip.classList.toggle('collapsed', g.collapsed);
  g.chip.replaceChildren(el('span', { class: 'gdot' }), g.name ? el('span', { class: 'gname' }, g.name) : '');
  g.chip.title = `${g.name || 'Group'} (${tabs.filter((t) => t.group === g.id).length} tabs) — click to ${g.collapsed ? 'expand' : 'collapse'}`;
}
const groupOf = (tab) => groups.find((g) => g.id === tab.group) || null;

/** Lay the strip out in model order: each group's label, then its tabs. */
function renderStrip() {
  const strip = $('#tabs');
  const seen = new Set();
  for (const t of tabs) {
    const g = groupOf(t);
    if (g && !seen.has(g.id)) {
      seen.add(g.id);
      strip.insertBefore(g.chip, $('#new'));
      paintGroup(g);
    }
    strip.insertBefore(t.button, $('#new'));
    t.button.classList.toggle('grouped', !!g);
    t.button.style.setProperty('--g', g ? GROUP_COLORS[g.color] : 'transparent');
    t.button.classList.toggle('collapsed', !!g?.collapsed && t !== active);
  }
  // Groups whose tabs have all gone go away (a group still being filled, as on restore, stays).
  for (const g of groups) if (seen.has(g.id)) g.hadTabs = true;
  for (const g of [...groups]) {
    if (!seen.has(g.id) && g.hadTabs) {
      groups.splice(groups.indexOf(g), 1);
      g.chip.classList.add('leave');
      setTimeout(() => g.chip.remove(), 420);
    }
  }
}

function toggleGroup(g) {
  g.collapsed = !g.collapsed;
  // Collapsing the group of the active tab moves to the nearest tab outside it.
  if (g.collapsed && active?.group === g.id) {
    const other = tabs.find((t) => t.group !== g.id);
    if (other) return select(other), renderStrip(), persist();
  }
  renderStrip();
  persist();
}

function addToGroup(tab, g) {
  const others = tabs.some((t) => t !== tab && t.group === g.id);
  tab.group = g.id;
  // Keep a group's tabs together: move the tab after the group's last tab (a new group starts
  // where the tab already is).
  if (others) {
    tabs.splice(tabs.indexOf(tab), 1);
    const last = tabs.map((t) => t.group).lastIndexOf(g.id);
    tabs.splice(last + 1, 0, tab);
  }
  g.collapsed = false;
  renderStrip();
  persist();
}
function ungroupTab(tab) {
  const g = groupOf(tab);
  if (!g) return;
  tab.group = null;
  tabs.splice(tabs.indexOf(tab), 1);
  const last = tabs.map((t) => t.group).lastIndexOf(g.id);
  tabs.splice(last < 0 ? tabs.length : last + 1, 0, tab);
  renderStrip();
  persist();
}

function renameGroup(g) {
  const input = el('input', { class: 'gname-input', value: g.name, placeholder: 'Name', spellcheck: 'false', size: '8' });
  g.chip.replaceChildren(el('span', { class: 'gdot' }), input);
  input.focus();
  input.select();
  const done = () => {
    g.name = input.value.trim();
    paintGroup(g);
    persist();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') input.blur();
  });
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('blur', done, { once: true });
}

/** The tab's icon: the site's favicon, a globe when it has none, the Tachyon mark on a new tab. */
function setIcon(tab) {
  const fav = tab.fav;
  if (!tab.url) return fav.replaceChildren(mark());
  if (tab.app) return fav.replaceChildren(appIcon(appById(tab.app.id), 15));
  if (!tab.iconSrc) return fav.replaceChildren(icon(ICONS.globe));
  if (fav.querySelector('img')?.getAttribute('src') === tab.iconSrc) return;
  const img = el('img', { src: tab.iconSrc, alt: '', class: 'fade' });
  img.onload = () => {
    if (!img.naturalWidth) return img.onerror();
    fav.replaceChildren(img);
    requestAnimationFrame(() => img.classList.remove('fade'));
  };
  img.onerror = () => {
    if (tab.iconSrc === img.getAttribute('src')) tab.iconSrc = '';
    fav.replaceChildren(icon(ICONS.globe));
  };
}
function mark() {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="-300 -124 424 331" fill="currentColor" class="mark">${$('#banner > g').innerHTML}</svg>`;
  return t.content.firstChild;
}
function setLoading(tab, on) {
  tab.button.classList.toggle('loading', on);
  if (tab === active) progress(on);
}

/** Press to select, drag sideways to move. Tabs dropped between two tabs of a group join it. */
function pressTab(e, tab) {
  if (e.button === 1) return e.preventDefault(), closeTab(tab);
  if (e.button !== 0 || e.target.closest('.x')) return;
  select(tab);
  const b = tab.button;
  let start = e.clientX;
  let dragging = false;
  const center = (t) => {
    const r = t.button.getBoundingClientRect();
    return r.left + r.width / 2;
  };
  const move = (ev) => {
    if (!dragging) {
      if (Math.abs(ev.clientX - start) < 5) return;
      dragging = true;
      b.setPointerCapture(e.pointerId);
      b.classList.add('dragging');
    }
    b.style.transform = `translateX(${ev.clientX - start}px)`;
    const i = tabs.indexOf(tab);
    const r = b.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    let to = -1;
    if (tabs[i + 1] && cx > center(tabs[i + 1])) to = i + 1;
    else if (tabs[i - 1] && cx < center(tabs[i - 1])) to = i - 1;
    if (to < 0) return;
    const before = b.offsetLeft;
    flip([...$('#tabs').children].filter((n) => n !== b), () => {
      tabs.splice(i, 1);
      tabs.splice(to, 0, tab);
      const left = tabs[to - 1];
      const right = tabs[to + 1];
      if (left?.group && left.group === right?.group) tab.group = left.group;
      else if (!(tab.group && (left?.group === tab.group || right?.group === tab.group))) tab.group = null;
      renderStrip();
    });
    start += b.offsetLeft - before;
    b.style.transform = `translateX(${ev.clientX - start}px)`;
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    if (!dragging) return;
    b.classList.remove('dragging');
    b.style.transform = '';
    persist();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

function newTab(url, { group = null, at = null, focus = true, args } = {}) {
  const tab = { url: '', title: 'New tab', iconSrc: '', frame: null, group: null };
  tab.label = el('span', { class: 'title' }, tab.title);
  tab.fav = el('span', { class: 'fav' });
  tab.button = el(
    'div',
    {
      class: 'tab enter',
      role: 'tab',
      onpointerdown: (e) => pressTab(e, tab),
      onauxclick: (e) => e.button === 1 && e.preventDefault(),
      oncontextmenu: (e) => (e.preventDefault(), tabMenu(e, tab)),
    },
    tab.fav,
    tab.label,
    el('button', { class: 'x', title: 'Close tab', onclick: (e) => (e.stopPropagation(), closeTab(tab)) }, icon(ICONS.close)),
  );
  setIcon(tab);
  if (at != null) tabs.splice(at, 0, tab);
  else tabs.push(tab);
  if (group) {
    tab.group = group.id;
    if (at == null) {
      tabs.pop();
      const last = tabs.map((t) => t.group).lastIndexOf(group.id);
      tabs.splice(last < 0 ? tabs.length : last + 1, 0, tab);
    }
  }
  renderStrip();
  requestAnimationFrame(() => requestAnimationFrame(() => tab.button.classList.remove('enter')));
  if (focus || !active) select(tab);
  if (url) go(url, tab, args);
  else if (focus) {
    $('#search').value = '';
    focusInput();
  }
  return tab;
}

function ensureFrame(tab) {
  if (tab.frame || !proxy) return tab.frame;
  const f = proxy.frame($('#views'));
  tab.frame = f;
  f.on('url', (u) => {
    let host = '';
    try {
      host = new URL(u).host;
    } catch {}
    if (host !== tab.host) {
      tab.host = host;
      tab.iconSrc = '';
      tab.triedIco = false;
    }
    tab.url = u;
    tab.button.title = `${tab.title}\n${host}`;
    setIcon(tab);
    if (tab === active) $('#address').value = u;
    persist();
  });
  f.on('title', (t) => {
    tab.title = t || tab.url;
    tab.label.textContent = tab.title;
    tab.button.title = `${tab.title}\n${tab.host || ''}`;
    if (tab === active) cloak.setReal(`${tab.title} · Tachyon`, tab.iconSrc);
  });
  f.on('icon', (src) => {
    tab.iconSrc = src;
    if (tab === active) cloak.setReal(`${tab.title} · Tachyon`, src);
    setIcon(tab);
  });
  f.on('load', () => {
    setLoading(tab, false);
    // No <link rel=icon>: try the site's /favicon.ico, as browsers do.
    if (!tab.iconSrc && !tab.triedIco && tab.host) {
      tab.triedIco = true;
      try {
        tab.iconSrc = proxy.encode(`${new URL(tab.url).origin}/favicon.ico`);
        setIcon(tab);
      } catch {}
    }
    try {
      f.window.addEventListener('beforeunload', () => setLoading(tab, true));
    } catch {}
    cloak.watch(f.window, f.iframe);
    pageMenus(tab);
    if (dev.isOpen && tab === active) dev.attach(tab);
  });
  return f;
}

function go(input, tab = active, args = {}) {
  const text = input.trim();
  if (!text) return;
  if (/^tachyon:\/\//i.test(text)) return openApp(tab, text, args);
  if (/^\?\s*\S/.test(text)) return openApp(tab, 'tachyon://ai', { ask: text.replace(/^\?\s*/, '') });
  if (!proxy) return toast('Not connected to a relay');
  if (tab.app) closeApp(tab);
  const f = ensureFrame(tab);
  f.go(input);
  tab.url = f.url;
  select(tab);
  setLoading(tab, true);
  setIcon(tab);
  persist();
}

// App tabs (tachyon://youtube, …): an app's view takes the place of the page.

function appContext(tab, app) {
  return {
    api,
    settings,
    toast,
    tab,
    get proxy() {
      return proxy;
    },
    get active() {
      return tab === active;
    },
    img: (url) => (url && proxy && /^https?:/.test(url) ? proxy.encode(url) : url || ''),
    open: (url, { here = false, background = false } = {}) => (here ? go(url, tab) : newTab(url, { focus: !background, group: groupOf(tab) })),
    openApp: (id, args = {}, { here = false } = {}) => (here ? openApp(tab, `tachyon://${id}`, args) : newTab(`tachyon://${id}`, { args, group: groupOf(tab) })),
    setTitle: (t) => {
      tab.title = t || app.name;
      tab.label.textContent = tab.title;
      tab.button.title = tab.title;
      if (tab === active) cloak.setReal(`${tab.title} · Tachyon`, '');
    },
    setPath: (path) => {
      tab.url = `tachyon://${app.id}${path ? `/${path}` : ''}`;
      if (tab === active) $('#address').value = tab.url;
      persist();
    },
    signIn: () => newTab('tachyon://profile'),
    focus: () => select(tab),
    openSettings: (to) => openSettings(to),
  };
}

async function openApp(tab, url, args = {}) {
  const parsed = parseAppUrl(url);
  if (!parsed) return toast('There is no app at that address');
  const app = appById(parsed.id);
  if (tab.frame) {
    tab.frame.destroy();
    tab.frame = null;
  }
  setLoading(tab, false);
  if (tab.app?.id === app.id && tab.app.inst?.navigate && !args.fresh) {
    tab.app.inst.navigate({ ...parsed, ...args });
    return select(tab);
  }
  closeApp(tab);
  const view = el('div', { class: 'app-view', 'data-app': app.id }, el('div', { class: 'app-loading' }, spinner()));
  $('#views').append(view);
  tab.app = { id: app.id, view, inst: null };
  tab.url = url;
  tab.iconSrc = '';
  tab.host = '';
  tab.title = app.name;
  tab.label.textContent = app.name;
  setIcon(tab);
  select(tab);
  persist();
  try {
    const mod = await app.load();
    if (tab.app?.view !== view) return;
    view.replaceChildren();
    tab.app.inst = (await mod.mount(view, appContext(tab, app), { ...parsed, ...args })) || {};
  } catch (e) {
    console.error(e);
    if (tab.app?.view === view) view.replaceChildren(errorBox(e, () => openApp(tab, tab.url, { fresh: true })));
  }
}
function closeApp(tab) {
  if (!tab.app) return;
  try {
    tab.app.inst?.destroy?.();
  } catch {}
  const v = tab.app.view;
  v.classList.remove('on');
  setTimeout(() => v.remove(), 420);
  tab.app = null;
}

// The launcher: apps, your account and settings, from the bar or the home screen.

function toggleLauncher(anchor) {
  if ($('#launcher')) return closeLauncher();
  const r = anchor.getBoundingClientRect();
  const me = api.me;
  const openHere = (url) => {
    closeLauncher();
    if (active && !active.url) go(url, active);
    else newTab(url);
  };
  const panel = el(
    'div',
    { id: 'launcher', style: `top:${r.bottom + 8}px;right:${Math.max(8, innerWidth - r.right)}px` },
    el(
      'button',
      { class: 'launcher-account', onclick: () => openHere('tachyon://profile') },
      me ? avatar(me, 40) : el('span', { class: 'avatar launcher-anon', style: '--s:40px' }, appIcon(appById('profile'), 20)),
      el('span', { class: 'who' }, el('span', { class: 'name' }, me ? me.name : 'Sign in'), el('span', { class: 'sub' }, me ? me.status || `@${me.username}` : api.ready ? 'Sync, chat and AI' : 'No app server set')),
      icon(ICONS.forward),
    ),
    el(
      'div',
      { class: 'launcher-grid' },
      ...APPS.filter((a) => a.id !== 'profile').map((a, i) =>
        el('button', { class: 'launcher-app', style: `--i:${i}`, onclick: () => openHere(`tachyon://${a.id}`) }, el('span', { class: 'app-icon' }, appIcon(a, 22)), el('span', { class: 'app-name' }, a.name)),
      ),
    ),
    el(
      'div',
      { class: 'launcher-foot' },
      el('button', { class: 'launcher-row', onclick: () => (closeLauncher(), openSettings()) }, icon(ICONS.gear), el('span', {}, 'Settings'), el('span', { class: 'keys' }, el('kbd', {}, 'Alt'), el('kbd', {}, ','))),
      me ? el('button', { class: 'launcher-row', onclick: async () => (closeLauncher(), await api.logout(), localStorage.removeItem('tachyon:ticket'), CONFIG.requireAccount ? location.reload() : toast('Signed out')) }, icon('<path d="M9.5 3.5H4.5v9h5M7.5 8h7M12 5.5 14.5 8 12 10.5"/>'), el('span', {}, 'Sign out')) : '',
    ),
  );
  document.body.append(panel);
  requestAnimationFrame(() => panel.classList.add('on'));
  setTimeout(() => addEventListener('pointerdown', launcherOutside, true));
}
function launcherOutside(e) {
  if (!e.target.closest('#launcher, #apps, #apps2')) closeLauncher();
}
function closeLauncher() {
  const p = $('#launcher');
  removeEventListener('pointerdown', launcherOutside, true);
  if (!p) return;
  p.id = '';
  p.classList.add('launcher-closing');
  p.classList.remove('on');
  setTimeout(() => p.remove(), 220);
}
function renderAccount() {
  for (const b of [$('#apps'), $('#apps2')]) {
    if (!b) continue;
    if (!b.firstChild) b.append(icon(ICONS.grid));
    b.title = 'Menu (Alt+A)';
  }
}

function select(tab) {
  active = tab;
  const g = groupOf(tab);
  if (g?.collapsed) g.collapsed = false;
  if (tab.button.isConnected) renderStrip();
  progress(tab.button.classList.contains('loading'));
  for (const t of tabs) {
    t.button.classList.toggle('on', t === tab);
    t.frame?.iframe.classList.toggle('on', t === tab && !!t.url && !t.app);
    t.app?.view.classList.toggle('on', t === tab);
  }
  const browsing = !!tab.url;
  document.body.classList.toggle('chrome', browsing || tabs.length > 1);
  document.body.classList.toggle('site', browsing);
  $('#home').classList.toggle('hidden', browsing);
  $('#address').value = tab.url;
  document.body.classList.toggle('in-app', !!tab.app);
  if (dev.isOpen) browsing && !tab.app ? dev.attach(tab) : dev.close();
  $('#devtools').classList.toggle('on', dev.isOpen);
  cloak.setReal(browsing ? `${tab.title} · Tachyon` : 'Tachyon', browsing ? tab.iconSrc : '');
  pauseBackground();
  measureBar();
  document.dispatchEvent(new CustomEvent('tachyon:tab'));
}

function closeTab(tab, { remember = true } = {}) {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  if (remember && tab.url) {
    const g = groupOf(tab);
    closedTabs.unshift({ url: tab.url, title: tab.title, index: i, group: g ? { id: g.id, name: g.name, color: g.color } : null });
    closedTabs = closedTabs.slice(0, 25);
    localStorage.setItem('tachyon:closed', JSON.stringify(closedTabs));
  }
  tabs.splice(i, 1);
  tab.button.classList.add('leave');
  setTimeout(() => tab.button.remove(), 420);
  tab.frame?.destroy();
  closeApp(tab);
  if (!tabs.length) newTab();
  else select(tab === active ? tabs[Math.min(i, tabs.length - 1)] : active);
  renderStrip();
  persist();
}

function reopenClosed() {
  const c = closedTabs.shift();
  localStorage.setItem('tachyon:closed', JSON.stringify(closedTabs));
  if (!c) return toast('No recently closed tabs');
  let g = null;
  if (c.group) g = groups.find((x) => x.id === c.group.id) || makeGroup(c.group);
  newTab(c.url, { group: g, at: g ? null : Math.min(c.index, tabs.length) });
}

// Right-click menus

/** Right-click inside a page: our menu (links, images, selection, navigation, Inspect).
 * Text fields keep the browser's menu, and Shift+right-click always gives it. */
function pageMenus(tab) {
  const w = tab.frame?.window;
  let doc;
  try {
    doc = w.document;
  } catch {
    return;
  }
  if (!doc || doc.__tachyonMenus) return;
  doc.__tachyonMenus = true;
  doc.addEventListener('contextmenu', (e) => {
    if (e.shiftKey || e.defaultPrevented) return;
    const t = e.target;
    if (t.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"]')) return;
    e.preventDefault();
    const r = tab.frame.iframe.getBoundingClientRect();
    const at = { clientX: r.left + e.clientX, clientY: r.top + e.clientY };
    const link = t.closest?.('a[href]');
    const img = t.closest?.('img');
    const selection = String(w.getSelection?.() || '').trim();
    const copy = (text, what) => navigator.clipboard.writeText(text).then(() => toast(`${what} copied`), () => toast('Could not copy'));
    contextMenu(at, [
      ...(link ? [{ label: 'Open link in new tab', action: () => newTab(link.href, { group: groupOf(tab), focus: false }) }, { label: 'Copy link address', action: () => copy(link.href, 'Link') }, '-'] : []),
      ...(img?.currentSrc || img?.src ? [{ label: 'Open image in new tab', action: () => newTab(img.currentSrc || img.src, { focus: false }) }, { label: 'Copy image address', action: () => copy(img.currentSrc || img.src, 'Image address') }, '-'] : []),
      ...(selection ? [{ label: 'Copy', keys: 'Ctrl C', action: () => copy(selection, 'Text') }, { label: `Search for “${selection.length > 24 ? selection.slice(0, 24) + '…' : selection}”`, action: () => newTab(selection, { focus: true }) }, '-'] : []),
      { label: 'Back', keys: 'Alt ←', action: () => tab.frame.back() },
      { label: 'Forward', keys: 'Alt →', action: () => tab.frame.forward() },
      { label: 'Reload', keys: 'Ctrl R', action: () => (tab.frame.reload(), setLoading(tab, true)) },
      '-',
      { label: 'Summarize this page with AI', action: () => newTab('tachyon://ai', { args: { task: 'summarize', context: `${doc.title}\n${tab.url}\n\n${(doc.body?.innerText || '').slice(0, 24000)}`, ask: `Summarize “${doc.title || tab.url}”` }, group: groupOf(tab) }) },
      ...(selection ? [{ label: 'Explain selection with AI', action: () => newTab('tachyon://ai', { args: { task: 'explain', context: `From ${tab.url}`, ask: selection.slice(0, 4000) }, group: groupOf(tab) }) }] : []),
      '-',
      { label: 'Copy page address', action: () => copy(tab.url, 'Address') },
      { label: 'Inspect', keys: 'Ctrl Shift E', action: () => { dev.selected = t.nodeType === 1 ? t : t.parentElement; dev.view = 'elements'; dev.open(tab); $('#devtools').classList.add('on'); } },
    ]);
  });
}

function tabMenu(e, tab) {
  const g = groupOf(tab);
  contextMenu(e, [
    { label: 'New tab', keys: 'Alt T', action: () => newTab() },
    { label: 'Duplicate', action: () => tab.url && newTab(tab.url, { group: g, at: g ? null : tabs.indexOf(tab) + 1 }), disabled: !tab.url },
    '-',
    { label: 'Add to new group', action: () => { const ng = makeGroup(); addToGroup(tab, ng); renameGroup(ng); } },
    ...groups.filter((x) => x.id !== tab.group).map((x) => ({ label: `Add to ${x.name || 'group'}`, color: GROUP_COLORS[x.color], action: () => addToGroup(tab, x) })),
    ...(g ? [{ label: 'Remove from group', action: () => ungroupTab(tab) }] : []),
    '-',
    { label: 'Reopen closed tab', keys: 'Alt Shift T', action: reopenClosed, disabled: !closedTabs.length },
    { label: 'Close other tabs', action: () => tabs.filter((t) => t !== tab).forEach((t) => closeTab(t)), disabled: tabs.length < 2 },
    { label: 'Close tab', keys: 'Alt W', action: () => closeTab(tab) },
  ]);
}

function groupMenu(e, g) {
  const swatches = el(
    'div',
    { class: 'menu-swatches' },
    ...Object.entries(GROUP_COLORS).map(([name, c]) =>
      el('button', { class: g.color === name ? 'on' : '', title: name, style: `--g:${c}`, onclick: () => { g.color = name; renderStrip(); persist(); closeMenu(); } }),
    ),
  );
  contextMenu(e, [
    { label: 'Rename', action: () => renameGroup(g) },
    { node: swatches },
    '-',
    { label: g.collapsed ? 'Expand' : 'Collapse', action: () => toggleGroup(g) },
    { label: 'New tab in group', action: () => newTab('', { group: g }) },
    { label: 'Ungroup', action: () => { tabs.filter((t) => t.group === g.id).forEach((t) => (t.group = null)); renderStrip(); persist(); } },
    { label: 'Close group', action: () => tabs.filter((t) => t.group === g.id).forEach((t) => closeTab(t)) },
  ]);
}



function persist() {
  if (!settings.restoreTabs) return localStorage.removeItem('tachyon:tabs');
  const kept = tabs.filter((t) => t.url);
  const used = new Set(kept.map((t) => t.group));
  localStorage.setItem(
    'tachyon:tabs',
    JSON.stringify({
      v: 2,
      tabs: kept.map((t) => ({ url: t.url, group: t.group })),
      groups: groups.filter((g) => used.has(g.id)).map(({ id, name, color, collapsed }) => ({ id, name, color, collapsed })),
    }),
  );
}

function focusInput() {
  requestAnimationFrame(() => (active?.url ? $('#address') : $('#search')).focus());
}

function progress(on) {
  const p = $('#progress');
  const running = p.classList.contains('run');
  if (on === running) return;
  p.className = '';
  void p.offsetWidth;
  p.className = on ? 'run' : 'done';
}

function measureBar() {
  document.documentElement.style.setProperty('--bar-h', `${$('#bar').offsetHeight}px`);
}

// Dev tools (devtools.js), docked under the page, following the active tab.

const dev = new DevTools($('#dev'), {
  decode: (u) => proxy?.decode(u) ?? null,
  cookies: (host) => proxy?.cookies(host) ?? Promise.resolve([]),
});
function devtools(tab = active) {
  if (!tab?.url) return toast('Open a page to inspect it');
  dev.toggle(tab);
  $('#devtools').classList.toggle('on', dev.isOpen);
}

let section = 'appearance';
const SECTIONS = [
  ['appearance', 'Appearance'],
  ['browsing', 'Browsing'],
  ['cloak', 'Cloak'],
  ['privacy', 'Privacy'],
  ['connection', 'Connection'],
  ['about', 'About'],
];

function openSettings(to) {
  if (typeof to === 'string') section = to;
  renderSettings(true);
  document.body.classList.add('settings');
}
function closeSettings() {
  document.body.classList.remove('settings');
}

function renderSettings(animate = false) {
  const set = (k, v, { reconnect = false } = {}) => {
    settings[k] = v;
    save();
    apply();
    renderSettings();
    if (reconnect) reconnectSoon();
  };
  const seg = (k, options, opts) =>
    el(
      'div',
      { class: 'seg', 'data-key': k },
      ...options.map(([v, label]) => el('button', { class: settings[k] === v ? 'on' : '', onclick: (e) => (k === 'theme' ? themeTo(e, v) : set(k, v, opts)) }, label)),
    );
  const toggle = (k) => el('button', { class: `toggle ${settings[k] ? 'on' : ''}`, 'data-key': k, role: 'switch', 'aria-checked': String(!!settings[k]), onclick: () => set(k, !settings[k]) });
  const row = (label, desc, control) =>
    el('div', { class: 'row', 'data-key': label }, el('div', { class: 'what' }, el('div', { class: 'label' }, label), desc ? el('div', { class: 'desc' }, desc) : ''), control);
  const themeTo = (e, v) => {
    if (settings.theme === v) return;
    const swap = () => set('theme', v);
    // No view transition over an open site: it shares the compositor with the site's page, and
    // Chrome crashes when a transition runs beside a playing video (see runtime/install.ts).
    if (!document.startViewTransition || settings.motion === 'reduced' || document.querySelector('#views > iframe.on')) return swap();
    const r = Math.hypot(Math.max(e.clientX, innerWidth - e.clientX), Math.max(e.clientY, innerHeight - e.clientY));
    document.documentElement.style.setProperty('--vt', `circle(0 at ${e.clientX}px ${e.clientY}px)`);
    document.documentElement.style.setProperty('--vt-end', `circle(${r}px at ${e.clientX}px ${e.clientY}px)`);
    document.startViewTransition(swap);
  };
  const field = (k, type = 'text', placeholder = '') => {
    const input = el('input', { type, placeholder, value: settings[k] ?? '', spellcheck: 'false', 'data-key': k });
    input.addEventListener('change', () => set(k, input.value.trim(), { reconnect: true }));
    return input;
  };

  // Section list
  const nav = el(
    'nav',
    {},
    el('div', { class: 'title' }, 'Settings'),
    ...SECTIONS.map(([id, name]) =>
      el(
        'button',
        {
          class: section === id ? 'on' : '',
          onclick: () => {
            if (section === id) return;
            section = id;
            renderSettings(true);
          },
        },
        name,
      ),
    ),
  );
  nav.id = 'sections';
  morph($('#sections'), nav);

  // The section itself
  let rows = [];
  if (section === 'appearance') {
    const speed = el('input', { type: 'range', min: '0.2', max: '3', step: '0.1', value: String(settings.speed) });
    speed.addEventListener('input', () => {
      settings.speed = Number(speed.value);
      save();
      bg.speed = settings.speed;
    });
    rows = [
      row('Theme', 'Dark, light, or follow your system.', seg('theme', [['dark', 'Dark'], ['light', 'Light'], ['system', 'Auto']])),
      row('Background', 'The animated scene behind the home screen.', seg('background', [['stars', 'Stars'], ['ocean', 'Ocean'], ['flow', 'Flow'], ['none', 'None']])),
      row('Speed', 'How fast the background moves.', speed),
      row(
        'Accent',
        'Used for focus and highlights.',
        el(
          'div',
          { class: 'swatches' },
          ...ACCENTS.map((c) => el('button', { class: settings.accent === c ? 'on' : '', title: c || 'Ink', style: `background:${c || 'var(--ink)'}`, onclick: () => set('accent', c) })),
        ),
      ),
      row('Motion', 'Reduced turns animations off.', seg('motion', [['full', 'Full'], ['reduced', 'Reduced']])),
      row('Pause background while browsing', 'Saves battery while a site is open.', toggle('pauseWhileBrowsing')),
    ];
  } else if (section === 'browsing') {
    const engine = el('select', {}, ...Object.entries(SEARCH).map(([k, [name]]) => el('option', { value: k }, name)));
    engine.value = settings.search;
    engine.addEventListener('change', () => set('search', engine.value));
    rows = [
      row('Search engine', 'Used for anything that is not an address.', engine),
      row('Reopen tabs on start', 'Bring back your tabs next time.', toggle('restoreTabs')),
      row('Shortcuts on the home screen', 'Quick links under the search bar.', toggle('showShortcuts')),
    ];
  } else if (section === 'cloak') {
    rows = cloakRows({ row, field: cloakField, toggle: cloakToggle, seg: cloakSeg });
  } else if (section === 'privacy') {
    rows = [
      row('Password', settings.lock ? 'Tachyon asks for it when it opens.' : 'Ask for a password when Tachyon opens.', settings.lock
        ? el('button', { class: 'button', onclick: () => set('lock', '') }, 'Remove')
        : (() => {
            const input = el('input', { type: 'password', placeholder: 'New password' });
            input.addEventListener('change', async () => input.value && set('lock', await hashPassword(input.value)));
            return input;
          })()),
      row('Cookies', 'Signs you out of every site.', el('button', { class: 'button', onclick: async () => (await proxy?.clearCookies(), toast('Cookies cleared')) }, 'Clear all')),
      row('Export', 'Settings, shortcuts, tabs and cookies, as a file you can import anywhere.', el('button', { class: 'button', onclick: exportData }, 'Export')),
      row('Import', 'Load a file you exported. Your sign-ins come with it.', el('button', { class: 'button', onclick: importData }, 'Import')),
    ];
  } else if (section === 'connection') {
    rows = [
      row('Status', '', el('span', { id: 'connection', class: 'muted' }, connection)),
      row('Route', 'Which way Tachyon reaches its servers right now.', el('span', { class: 'muted' }, /opentunnel/.test(settings.relay) ? 'OpenTunnel' : /ts\.net/.test(settings.relay) ? 'Tailscale Funnel' : settings.relay || 'None')),
      row('Relay', 'The address of your relay.', field('relay', 'text', 'wss://your-relay/tachyon')),
      row('Key', 'The access key your relay was set up with.', field('key', 'password')),
      row('App server', 'Accounts, chat, AI, YouTube and Music.', field('server', 'text', 'https://your-server')),
      row('Transport', 'Auto uses a WebSocket, and plain HTTPS where WebSockets are blocked.', seg('transport', [['auto', 'Auto'], ['ws', 'WebSocket'], ['http', 'HTTPS']], { reconnect: true })),
    ];
  } else {
    const keys = [
      ['New tab', 'Alt T'],
      ['Close tab', 'Alt W'],
      ['Reopen closed tab', 'Alt Shift T'],
      ['Next tab', 'Ctrl Tab'],
      ['Address bar', 'Ctrl L'],
      ['Back', 'Alt ←'],
      ['Forward', 'Alt →'],
      ['Reload', 'Ctrl R'],
      ['Dev tools', 'Ctrl Shift E'],
      ['Menu', 'Alt A'],
      ['Settings', 'Alt ,'],
      ['Search', '/'],
    ];
    const banner = $('#banner').cloneNode(true);
    banner.removeAttribute('id');
    banner.classList.add('about-banner');
    rows = [
      el('div', { class: 'about' }, banner, el('div', { class: 'desc' }, 'A web proxy built for speed. Version 0.1.0.')),
      el('h3', {}, 'Keyboard shortcuts'),
      ...keys.map(([what, combo]) => el('div', { class: 'row compact' }, el('div', { class: 'label' }, what), el('span', { class: 'keys' }, ...combo.split(' ').map((k) => el('kbd', {}, k))))),
    ];
  }
  const pane = el(
    'div',
    { class: animate ? 'enter' : '', 'data-key': section },
    el('header', {}, el('h2', {}, SECTIONS.find(([id]) => id === section)[1]), el('button', { class: 'icon', title: 'Close', onclick: closeSettings }, icon(ICONS.close))),
    ...rows,
  );
  rows.forEach((r, i) => r.style?.setProperty('--i', i));
  const current = $('#pane').firstElementChild;
  if (animate || !current) $('#pane').replaceChildren(pane);
  else morph(current, pane);
  requestAnimationFrame(() => {
    for (const box of document.querySelectorAll('#settings .seg')) slideIndicator(box);
    slideIndicator($('#sections'));
  });
  if (section === 'connection' && proxy) refreshStatus();
}

// Cloak settings: rows that write to settings.cloak.

function setCloak(k, v) {
  settings.cloak[k] = v;
  save();
  cloak.apply();
  renderSettings();
}
const cloakToggle = (k) => el('button', { class: `toggle ${settings.cloak[k] ? 'on' : ''}`, 'data-key': `cloak.${k}`, role: 'switch', onclick: () => setCloak(k, !settings.cloak[k]) });
const cloakSeg = (k, options) => el('div', { class: 'seg', 'data-key': `cloak.${k}` }, ...options.map(([v, label]) => el('button', { class: settings.cloak[k] === v ? 'on' : '', onclick: () => setCloak(k, v) }, label)));
const cloakField = (k, placeholder = '') => {
  const input = el('input', { type: 'text', placeholder, value: settings.cloak[k] ?? '', spellcheck: 'false', 'data-key': `cloak.${k}` });
  input.addEventListener('change', () => setCloak(k, input.value.trim()));
  return input;
};

function cloakRows({ row, field, toggle, seg }) {
  const c = settings.cloak;
  const look = el('select', {}, ...PRESETS.map((p) => el('option', { value: p.id }, p.name)), el('option', { value: 'custom' }, 'Custom'));
  look.value = c.preset;
  look.addEventListener('change', () => setCloak('preset', look.value));
  const upload = el('input', { type: 'file', accept: 'image/*', hidden: true });
  upload.addEventListener('change', async () => {
    const f = upload.files?.[0];
    if (!f) return;
    await cloak.saveCover(f);
    setCloak('cover', true);
    toast('Cover image saved');
  });
  const keyButton = el('button', { class: 'button' }, c.panicKey ? '' : 'Set key');
  if (c.panicKey) keyButton.append(...c.panicKey.split('+').map((k) => el('kbd', {}, k)));
  keyButton.onclick = () => {
    keyButton.replaceChildren('Press keys…');
    cloak.recording = true;
    const onKey = (e) => {
      const combo = Cloak.combo(e);
      if (!combo) return;
      e.preventDefault();
      removeEventListener('keydown', onKey, true);
      cloak.recording = false;
      setCloak('panicKey', combo === 'Escape' ? '' : combo);
    };
    addEventListener('keydown', onKey, true);
  };
  return [
    row('Cloak this tab', 'Show another site\'s title and icon in the browser tab.', toggle('enabled')),
    row('Look like', '', look),
    ...(c.preset === 'custom' ? [row('Title', '', field('title', 'Tab title')), row('Icon', 'An image or .ico URL.', field('icon', 'https://…/favicon.ico'))] : []),
    row('When', 'Always, or only while you are away from the tab.', seg('mode', [['always', 'Always'], ['away', 'When away']])),
    el('h3', {}, 'Cover'),
    row(
      'Cover image',
      'Shown over everything the moment you leave, gone when you come back.',
      el('div', { class: 'inline' }, cloak.coverUrl ? el('img', { class: 'thumb', src: cloak.coverUrl, alt: '' }) : '', upload, el('button', { class: 'button', onclick: () => upload.click() }, cloak.coverUrl ? 'Change' : 'Choose'), cloak.coverUrl ? el('button', { class: 'button', onclick: async () => (await cloak.removeCover(), setCloak('cover', false)) }, 'Remove') : ''),
    ),
    row('Use the cover', '', toggle('cover')),
    row('When I switch tabs', '', toggle('onHidden')),
    row('When the window loses focus', '', toggle('onBlur')),
    row('When the mouse leaves the window', '', toggle('onLeave')),
    el('h3', {}, 'Panic'),
    row('Panic key', 'Jumps straight to the safe page. Esc clears it.', keyButton),
    row('Safe page', '', field('panicUrl', 'https://classroom.google.com/')),
    el('h3', {}, 'about:blank'),
    row('Open in about:blank', 'Runs Tachyon inside a blank tab, so its address stays out of your history.', el('button', { class: 'button', onclick: () => cloak.openBlank() || toast('Allow pop-ups for this site, then try again') }, cloak.inBlank() ? 'Already open' : 'Open')),
    row('Always open in about:blank', '', toggle('autoBlank')),
  ];
}

// Password lock (keeps casual hands out; the password never leaves this browser).

async function hashPassword(pw) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tachyon-lock:' + pw));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function unlock() {
  if (!settings.lock) return Promise.resolve();
  const lock = $('#lock');
  const banner = $('#banner').cloneNode(true);
  banner.removeAttribute('id');
  $('.lock-banner').replaceChildren(banner);
  $('.lock-icon').replaceChildren(icon(ICONS.lock));
  $('#lock-go').replaceChildren(icon(ICONS.arrow));
  document.body.classList.add('locked');
  lock.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => lock.classList.add('on')));
  const input = $('#lock-input');
  input.focus();
  return new Promise((resolve) => {
    const tryIt = async () => {
      if (!input.value) return;
      if ((await hashPassword(input.value)) === settings.lock) {
        lock.classList.remove('on');
        document.body.classList.remove('locked');
        setTimeout(() => (lock.hidden = true), 420);
        resolve();
      } else {
        input.value = '';
        $('.lock-hint').textContent = 'Wrong password';
        lock.classList.remove('shake');
        void lock.offsetWidth;
        lock.classList.add('shake', 'wrong');
      }
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && tryIt());
    input.addEventListener('input', () => lock.classList.remove('wrong'));
    $('#lock-go').onclick = tryIt;
  });
}

// Export and import

async function exportData() {
  const { lock, ...rest } = settings;
  const data = { tachyon: 1, settings: rest, tabs: tabs.map((t) => t.url).filter(Boolean), cookies: (await proxy?.cookies().catch(() => [])) ?? [] };
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: `tachyon-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function importData() {
  const input = el('input', { type: 'file', accept: 'application/json,.json' });
  input.onchange = async () => {
    try {
      const data = JSON.parse(await input.files[0].text());
      if (data.tachyon !== 1) throw new Error('not a Tachyon export');
      Object.assign(settings, data.settings, { lock: settings.lock });
      save();
      if (Array.isArray(data.tabs)) localStorage.setItem('tachyon:tabs', JSON.stringify(data.tabs));
      if (Array.isArray(data.cookies) && proxy) await proxy.importCookies(data.cookies);
      toast('Imported');
      setTimeout(() => location.reload(), 600);
    } catch (e) {
      toast(`Could not import: ${e.message}`);
    }
  };
  input.click();
}

// Right-click on the home screen and the tab strip

function homeMenu(e) {
  if (e.target.closest('input, #shortcuts .shortcut')) return;
  e.preventDefault();
  const bgItems = [['stars', 'Stars'], ['ocean', 'Ocean'], ['flow', 'Flow'], ['none', 'None']].map(([k, name]) => ({
    label: `${settings.background === k ? '✓ ' : ''}Background: ${name}`,
    action: () => ((settings.background = k), save(), apply()),
  }));
  contextMenu(e, [
    { label: 'New tab', keys: 'Alt T', action: () => newTab() },
    { label: 'Reopen closed tab', keys: 'Alt Shift T', action: reopenClosed, disabled: !closedTabs.length },
    '-',
    ...bgItems,
    '-',
    { label: 'Settings', action: () => openSettings() },
  ]);
}

function stripMenu(e) {
  if (e.target.closest('.tab, .group-chip')) return;
  e.preventDefault();
  contextMenu(e, [
    { label: 'New tab', keys: 'Alt T', action: () => newTab() },
    { label: 'Reopen closed tab', keys: 'Alt Shift T', action: reopenClosed, disabled: !closedTabs.length },
  ]);
}

function shortcutMenu(e, i) {
  e.preventDefault();
  e.stopPropagation();
  const sc = settings.shortcuts[i];
  contextMenu(e, [
    { label: 'Open', action: () => go(sc.url) },
    { label: 'Open in new tab', action: () => newTab(sc.url) },
    '-',
    { label: 'Edit', action: () => editShortcut(i) },
    { label: 'Remove', action: () => removeShortcut(i) },
  ]);
}

// Shortcuts on the home screen: tiles, none until you add some.

function shortcutIcon(url) {
  try {
    return proxy ? proxy.encode(`https://www.google.com/s2/favicons?domain=${new URL(url).hostname}&sz=64`) : '';
  } catch {
    return '';
  }
}
function renderShortcuts() {
  const box = $('#shortcuts');
  const list = settings.showShortcuts ? settings.shortcuts : [];
  const tiles = list.map((sc, i) =>
    el(
      'div',
      { class: 'tile', 'data-key': sc.url, oncontextmenu: (e) => shortcutMenu(e, settings.shortcuts.indexOf(sc)) },
      el(
        'button',
        { class: 'tile-button', title: sc.url, onclick: () => go(sc.url) },
        el('span', { class: 'tile-icon' }, el('span', { class: 'letter' }, (sc.title[0] || '?').toUpperCase()), el('img', { src: shortcutIcon(sc.url), alt: '', onload: (e) => e.target.classList.add('ok'), onerror: (e) => e.target.remove() })),
        el('span', { class: 'tile-name' }, sc.title),
      ),
      el('button', { class: 'tile-edit', title: 'Edit', onclick: () => editShortcut(settings.shortcuts.indexOf(sc)) }, icon(ICONS.edit)),
    ),
  );
  const add = settings.showShortcuts
    ? el('div', { class: 'tile add', 'data-key': '+' }, el('button', { class: 'tile-button', title: 'Add a shortcut', onclick: () => editShortcut(-1) }, el('span', { class: 'tile-icon' }, icon(ICONS.plus)), el('span', { class: 'tile-name' }, 'Add shortcut')))
    : '';
  const next = el('div', { id: 'shortcuts' }, ...tiles, add);
  flip([...box.children], () => morph(box, next));
}
function removeShortcut(i) {
  const sc = settings.shortcuts[i];
  const tile = [...$('#shortcuts').children].find((t) => t.dataset.key === sc.url);
  settings.shortcuts.splice(i, 1);
  save();
  if (!tile) return renderShortcuts();
  tile.classList.add('leave');
  setTimeout(renderShortcuts, 220);
}
function editShortcut(i) {
  const sc = settings.shortcuts[i];
  dialog((close) => {
    const name = el('input', { placeholder: 'Name', value: sc?.title || '', spellcheck: 'false' });
    const url = el('input', { placeholder: 'Address, e.g. example.com', value: sc?.url || '', spellcheck: 'false' });
    const form = el(
      'form',
      { class: 'form' },
      el('h3', {}, sc ? 'Edit shortcut' : 'Add shortcut'),
      el('label', {}, el('span', {}, 'Name'), name),
      el('label', {}, el('span', {}, 'Address'), url),
      el(
        'div',
        { class: 'actions' },
        sc ? el('button', { type: 'button', class: 'button danger', onclick: () => (close(), removeShortcut(i)) }, 'Remove') : '',
        el('span', { class: 'spacer' }),
        el('button', { type: 'button', class: 'button', onclick: close }, 'Cancel'),
        el('button', { class: 'button primary' }, sc ? 'Save' : 'Add'),
      ),
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!url.value.trim()) return url.focus();
      const resolved = proxy ? proxy.resolve(url.value.trim()) : url.value.trim();
      let title = name.value.trim();
      if (!title) {
        try {
          title = new URL(resolved).hostname.replace(/^www\./, '').split('.')[0];
          title = title[0].toUpperCase() + title.slice(1);
        } catch {
          title = url.value.trim();
        }
      }
      if (settings.shortcuts.some((x, j) => x.url === resolved && j !== i)) return toast('That shortcut is already there');
      if (sc) settings.shortcuts[i] = { title, url: resolved };
      else settings.shortcuts.push({ title, url: resolved });
      save();
      close();
      renderShortcuts();
    });
    setTimeout(() => (sc ? name : url).focus(), 60);
    return form;
  });
}

let reconnectTimer = 0;
function reconnectSoon() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(async () => {
    if (!settings.relay) return;
    persist();
    await Tachyon.start({ relay: settings.relay, key: await relayKey(), transport: settings.transport, search: SEARCH[settings.search][1] });
    location.reload();
  }, 600);
}

// Wiring

for (const [id, name] of [['#new', 'plus'], ['#back', 'back'], ['#forward', 'forward'], ['#reload', 'reload'], ['#devtools', 'code']]) {
  $(id).append(icon(ICONS[name]));
}
$('#search-icon').append(icon(ICONS.search));
$('#new').onclick = () => newTab();
$('#back').onclick = () => (active?.app ? active.app.inst?.back?.() : active?.frame?.back());
$('#forward').onclick = () => (active?.app ? active.app.inst?.forward?.() : active?.frame?.forward());
$('#apps').onclick = (e) => toggleLauncher(e.currentTarget);
$('#apps2').onclick = (e) => toggleLauncher(e.currentTarget);
$('#reload').onclick = () => {
  const b = $('#reload');
  b.classList.remove('spin');
  void b.offsetWidth;
  b.classList.add('spin');
  if (active?.app) openApp(active, active.url, { fresh: true });
  else if (active?.frame) active.frame.reload(), setLoading(active, true);
};
$('#devtools').onclick = () => devtools();
$('#scrim').onclick = closeSettings;
$('#home').addEventListener('contextmenu', homeMenu);
$('#bg').addEventListener('contextmenu', homeMenu);
$('#tabs').addEventListener('contextmenu', stripMenu);
$('#tabs').addEventListener('wheel', (e) => e.deltaY && !e.deltaX && ($('#tabs').scrollLeft += e.deltaY), { passive: true });
for (const input of [$('#search'), $('#address')]) {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      go(input.value);
      input.blur();
    }
    if (e.key === 'Escape') input.blur();
  });
  input.addEventListener('focus', () => input.select());
}
addEventListener('resize', measureBar);
addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const alt = e.altKey && !e.ctrlKey && !e.metaKey;
  // Chrome keeps Ctrl+T/W/Tab/Shift+T for itself in normal tabs; the Alt versions always reach us.
  if ((mod || alt) && e.shiftKey && e.code === 'KeyT') (e.preventDefault(), reopenClosed());
  else if ((mod || alt) && !e.shiftKey && e.code === 'KeyT') (e.preventDefault(), newTab());
  else if (alt && e.code === 'KeyW') (e.preventDefault(), closeTab(active));
  else if (mod && e.key === 'w') (e.preventDefault(), closeTab(active));
  else if (mod && e.key === 'l') (e.preventDefault(), (active?.url ? $('#address') : $('#search')).focus());
  else if (mod && e.shiftKey && (e.key === 'E' || e.key === 'e')) (e.preventDefault(), devtools());
  else if (mod && e.key === 'r' && active?.frame) (e.preventDefault(), active.frame.reload(), setLoading(active, true));
  else if (mod && e.key === 'Tab' && tabs.length > 1) {
    e.preventDefault();
    select(tabs[(tabs.indexOf(active) + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]);
  } else if (e.altKey && e.key === 'ArrowLeft') active?.frame?.back();
  else if (e.altKey && e.key === 'ArrowRight') active?.frame?.forward();
  else if (alt && !e.shiftKey && e.code === 'KeyA') (e.preventDefault(), toggleLauncher(active?.url ? $('#apps') : $('#apps2')));
  else if (alt && e.code === 'Comma') (e.preventDefault(), closeLauncher(), openSettings());
  else if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyA') {
    // The admin panel: only for admin accounts (the server checks every request too).
    if (api.me?.admin) (e.preventDefault(), import('./admin.js').then((m) => m.toggleAdmin(api, toast)));
  }
  else if (e.key === 'Escape') (closeSettings(), closeLauncher());
  else if (e.key === '/' && !active?.url && document.activeElement?.tagName !== 'INPUT') (e.preventDefault(), $('#search').focus());
});

apply();
const params = new URLSearchParams(location.search);
if (settings.cloak.autoBlank && !cloak.inBlank() && !params.has('blank')) {
  // Pop-ups need a click: try now, else on the first click.
  if (!cloak.openBlank()) {
    toast('Click anywhere to open in about:blank');
    addEventListener('pointerdown', () => cloak.openBlank(), { once: true, capture: true });
  }
}
renderAccount();
// Starting up: the home screen shows only the wordmark until the first tab is ready (or the lock
// screen takes over); then everything else rises in.
function hideSplash() {
  document.body.classList.remove('booting');
}
if (settings.lock) hideSplash();
await unlock();
await gate();
await connect();
if (api.signedIn) api.refresh().then(pullSettings);
listen();
renderShortcuts();
checkVersion();
setInterval(checkVersion, 10 * 60 * 1000);
const savedRaw = settings.restoreTabs ? JSON.parse(localStorage.getItem('tachyon:tabs') || '[]') : [];
// v1 saved a list of URLs; v2 saves tabs with their groups.
const saved = Array.isArray(savedRaw) ? savedRaw.map((url) => ({ url, group: null })) : savedRaw.tabs || [];
for (const g of Array.isArray(savedRaw) ? [] : savedRaw.groups || []) makeGroup(g);
const start = params.get('url');
if (start) newTab(start);
else if (saved.length && proxy) saved.forEach((t) => newTab(t.url, { group: groups.find((g) => g.id === t.group) || null }));
else newTab();
hideSplash();
