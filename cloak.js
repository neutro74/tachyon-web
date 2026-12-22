// The cloak: what the browser tab shows (title, favicon), a cover image over everything when you
// look away, a panic key, and launching inside about:blank so the real address stays out of the
// address bar and history.

export const PRESETS = [
  { id: 'classroom', name: 'Google Classroom', title: 'Home', icon: 'https://ssl.gstatic.com/classroom/favicon.png' },
  { id: 'gmail', name: 'Gmail', title: 'Inbox - Gmail', icon: 'https://ssl.gstatic.com/ui/v1/icons/mail/rfr/gmail.ico' },
  { id: 'google', name: 'Google', title: 'Google', icon: 'https://www.google.com/favicon.ico' },
  { id: 'drive', name: 'Google Drive', title: 'My Drive - Google Drive', icon: 'https://ssl.gstatic.com/images/branding/product/2x/drive_2020q4_48dp.png' },
  { id: 'docs', name: 'Google Docs', title: 'Google Docs', icon: 'https://ssl.gstatic.com/docs/documents/images/kix-favicon-2023q4.ico' },
  { id: 'slides', name: 'Google Slides', title: 'Google Slides', icon: 'https://ssl.gstatic.com/docs/presentations/images/favicon-2023q4.ico' },
  { id: 'canvas', name: 'Canvas', title: 'Dashboard', icon: 'https://canvas.instructure.com/favicon.ico' },
  { id: 'schoology', name: 'Schoology', title: 'Home | Schoology', icon: 'https://app.schoology.com/favicon.ico' },
  { id: 'clever', name: 'Clever', title: 'Clever | Portal', icon: 'https://clever.com/favicon.ico' },
  { id: 'khan', name: 'Khan Academy', title: 'Khan Academy', icon: 'https://www.khanacademy.org/favicon.ico' },
  { id: 'desmos', name: 'Desmos', title: 'Desmos | Graphing Calculator', icon: 'https://www.desmos.com/favicon.ico' },
  { id: 'wikipedia', name: 'Wikipedia', title: 'Wikipedia, the free encyclopedia', icon: 'https://en.wikipedia.org/static/favicon/wikipedia.ico' },
];

export const CLOAK_DEFAULTS = {
  enabled: false,
  preset: 'classroom',
  title: '',
  icon: '',
  mode: 'always', // 'always' | 'away'
  cover: false,
  onHidden: true, // switching to another tab
  onBlur: true, // another window or app takes focus
  onLeave: false, // the mouse leaves the window
  panicKey: '',
  panicUrl: 'https://classroom.google.com/',
  autoBlank: false,
};

// The cover image is kept in IndexedDB (it can be large).
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('tachyon-ui', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('files', mode);
    const req = fn(tx.objectStore('files'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export class Cloak {
  /** @param {{ get(): any, fetchIcon(url: string): Promise<string | null> }} env */
  constructor(env) {
    this.env = env;
    this.real = { title: document.title, icon: 'logo.svg' };
    this.away = false;
    this.coverUrl = null;
    this.coverEl = document.createElement('div');
    this.coverEl.id = 'cover';
    this.coverEl.setAttribute('aria-hidden', 'true');
    document.body.append(this.coverEl);
    this.icons = JSON.parse(localStorage.getItem('tachyon:cloak-icons') || '{}');
    this.watch(window);
    document.addEventListener('visibilitychange', () => document.hidden && this.leave('hidden'));
    this.loadCover();
  }

  get c() {
    return this.env.get();
  }

  /** The document that owns the browser tab: ours, or the about:blank page we run inside. */
  tabDoc() {
    try {
      if (window.top !== window && window.top.document) return window.top.document;
    } catch {}
    return document;
  }

  disguise() {
    const c = this.c;
    const p = PRESETS.find((x) => x.id === c.preset);
    const title = c.preset === 'custom' ? c.title || 'New Tab' : p?.title || 'New Tab';
    const iconUrl = c.preset === 'custom' ? c.icon : p?.icon;
    return { title, icon: (iconUrl && this.icons[iconUrl]) || iconUrl || '' };
  }

  /** The title and icon the tab should show right now. */
  apply() {
    const c = this.c;
    const disguised = c.enabled && (c.mode === 'always' || this.away);
    const { title, icon } = disguised ? this.disguise() : this.real;
    for (const doc of new Set([this.tabDoc(), document])) {
      if (doc.title !== title) doc.title = title;
      let link = doc.querySelector('link[rel~="icon"]');
      if (!link) {
        link = doc.createElement('link');
        link.rel = 'icon';
        doc.head.append(link);
      }
      const href = icon || 'logo.svg';
      if (link.getAttribute('href') !== href) link.setAttribute('href', href);
    }
    if (c.enabled) this.cacheIcon();
  }

  /** What the tab shows when not disguised (the page you are on). */
  setReal(title, icon) {
    this.real = { title, icon: icon || 'logo.svg' };
    this.apply();
  }

  /** Fetch the preset's real icon once, through the relay, and keep it as a data: URL. */
  async cacheIcon() {
    const c = this.c;
    const url = c.preset === 'custom' ? c.icon : PRESETS.find((x) => x.id === c.preset)?.icon;
    if (!url || url.startsWith('data:') || this.icons[url] || this.fetching === url) return;
    this.fetching = url;
    const data = await this.env.fetchIcon(url).catch(() => null);
    this.fetching = null;
    if (data) {
      this.icons[url] = data;
      localStorage.setItem('tachyon:cloak-icons', JSON.stringify(this.icons));
      this.apply();
    }
  }

  // Looking away and coming back

  leave(why) {
    const c = this.c;
    if (!c.enabled || this.away) return;
    if (why === 'hidden' && !c.onHidden) return;
    if (why === 'blur' && !c.onBlur) return;
    if (why === 'leave' && !c.onLeave) return;
    this.away = true;
    if (c.cover && this.coverUrl) this.coverEl.classList.add('on');
    this.apply();
  }

  back() {
    if (!this.away) return;
    this.away = false;
    this.coverEl.classList.remove('on');
    this.apply();
  }

  /** Listen on a window (ours, or a proxied page's) for leaving, coming back and the panic key. */
  watch(win, frameEl = null) {
    try {
      win.addEventListener('keydown', (e) => this.onKey(e), true);
      win.addEventListener('blur', () =>
        setTimeout(() => {
          // Focus moving into one of our own frames is not leaving.
          if (!this.tabDoc().hasFocus()) this.leave('blur');
        }, 0),
      );
      win.addEventListener('focus', () => this.back());
      win.document.addEventListener('pointermove', () => this.back(), { passive: true });
      win.document.addEventListener('mouseout', (e) => {
        if (e.relatedTarget) return;
        const r = frameEl ? frameEl.getBoundingClientRect() : { left: 0, top: 0 };
        const x = r.left + e.clientX;
        const y = r.top + e.clientY;
        if (y <= 1 || x <= 1 || x >= innerWidth - 2 || y >= innerHeight - 2) this.leave('leave');
      });
    } catch {}
  }

  // Panic key

  static combo(e) {
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return '';
    const parts = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    if (e.metaKey) parts.push('Meta');
    // Letters by key code, so Shift (or Caps Lock) does not change what was pressed.
    const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    parts.push(key);
    return parts.join('+');
  }

  onKey(e) {
    if (this.recording) return;
    const key = this.c.panicKey;
    if (key && Cloak.combo(e) === key) {
      e.preventDefault();
      e.stopPropagation();
      this.panic();
    }
  }

  panic() {
    const url = this.c.panicUrl || 'https://classroom.google.com/';
    try {
      window.top.location.replace(url);
    } catch {
      location.replace(url);
    }
  }

  // Cover image

  async loadCover() {
    try {
      const blob = await idb('readonly', (s) => s.get('cover'));
      this.setCoverUrl(blob ? URL.createObjectURL(blob) : null);
    } catch {}
  }

  setCoverUrl(url) {
    if (this.coverUrl) URL.revokeObjectURL(this.coverUrl);
    this.coverUrl = url;
    this.coverEl.replaceChildren();
    if (url) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.draggable = false;
      this.coverEl.append(img);
    }
  }

  async saveCover(file) {
    await idb('readwrite', (s) => s.put(file, 'cover'));
    this.setCoverUrl(URL.createObjectURL(file));
  }

  async removeCover() {
    await idb('readwrite', (s) => s.delete('cover'));
    this.setCoverUrl(null);
  }

  // about:blank

  inBlank() {
    try {
      return window.top !== window && window.top.location.href === 'about:blank';
    } catch {
      return false;
    }
  }

  /** Reopen Tachyon inside an about:blank tab; this tab goes to the panic page so it leaves no trace. Needs a click. */
  openBlank() {
    const w = window.open('about:blank', '_blank');
    if (!w) return false;
    const { title, icon } = this.c.enabled ? this.disguise() : { title: 'New Tab', icon: '' };
    const doc = w.document;
    doc.title = title;
    if (icon) {
      const link = doc.createElement('link');
      link.rel = 'icon';
      link.href = icon;
      doc.head.append(link);
    }
    Object.assign(doc.body.style, { margin: '0', height: '100vh', overflow: 'hidden', background: '#000' });
    const frame = doc.createElement('iframe');
    const url = new URL(location.href);
    url.searchParams.set('blank', '1');
    frame.src = url.href;
    frame.allow = 'autoplay; fullscreen; clipboard-read; clipboard-write; encrypted-media; picture-in-picture; camera; microphone; geolocation; web-share';
    frame.allowFullscreen = true;
    Object.assign(frame.style, { border: '0', width: '100%', height: '100%', display: 'block' });
    doc.body.append(frame);
    location.replace(this.c.panicUrl || 'https://classroom.google.com/');
    return true;
  }
}
