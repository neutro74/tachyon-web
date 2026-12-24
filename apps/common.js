// Pieces the apps share: Markdown, avatars, proxied images, times, loading states.

import { el, icon } from '../ui.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-open>$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" data-open>$2</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}

/** Markdown to safe HTML: headings, lists, quotes, code blocks (with a copy button), tables, links. */
export function markdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```\s*([\w+-]*)/);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      out.push(`<div class="md-code"><div class="md-code-bar"><span>${esc(fence[1] || 'code')}</span><button class="md-copy" type="button">Copy</button></div><pre><code>${esc(body.join('\n'))}</code></pre></div>`);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`);
      i++;
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, ''));
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t.replace(/^\[( |x)\]\s*/i, (m, x) => (x.trim() ? '☑ ' : '☐ ')))}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(line) && /^\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      const row = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(row(lines[i++]));
      out.push(`<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|>\s?|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${inline(para.join('\n')).replace(/\n/g, '<br>')}</p>`);
  }
  return out.join('');
}

/** A Markdown element; links open in Tachyon tabs, code blocks copy. */
export function md(src, open) {
  const box = el('div', { class: 'md' });
  box.innerHTML = markdown(src);
  box.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-open]');
    if (a) {
      e.preventDefault();
      open?.(a.getAttribute('href'));
    }
    const copy = e.target.closest('.md-copy');
    if (copy) {
      navigator.clipboard.writeText(copy.closest('.md-code').querySelector('code').textContent);
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy'), 1200);
    }
  });
  return box;
}
export function setMd(box, src) {
  box.innerHTML = markdown(src);
}

/** First fenced code block in a reply, or the whole reply. */
export function codeFrom(text, lang) {
  const re = lang ? new RegExp('```\\s*' + lang + '[^\\n]*\\n([\\s\\S]*?)```', 'i') : /```[^\n]*\n([\s\S]*?)```/;
  const m = text.match(re) || text.match(/```[^\n]*\n([\s\S]*?)```/);
  return (m ? m[1] : text).trim();
}

// Profile images come from the app server as /api/media/… paths.
let mediaBase = '';
export const setMediaBase = (base) => (mediaBase = (base || '').replace(/\/$/, ''));
export const media = (u) => (u && u.startsWith('/') && !u.startsWith('//') ? mediaBase + u : u || '');
// Where the network blocks ordinary requests to the app server, its images come over the API socket
// (api.fetch) and are shown from blob: URLs instead.
let mediaApi = null;
const mediaCache = new Map();
export const setMediaApi = (api) => (mediaApi = api);
/** Set an <img>'s src to an app-server image, by whichever way works on this network. */
export function setImg(img, u) {
  if (!(mediaApi?.mode === 'socket' && u && u.startsWith('/') && !u.startsWith('//'))) return (img.src = media(u)), img;
  if (!mediaCache.has(u)) mediaCache.set(u, mediaApi.fetch(u).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => URL.createObjectURL(b)));
  mediaCache.get(u).then((src) => (img.src = src), () => img.dispatchEvent(new Event('error')));
  return img;
}
export async function mediaUrl(u) {
  if (!(mediaApi?.mode === 'socket' && u && u.startsWith('/') && !u.startsWith('//'))) return media(u);
  const img = setImg(new Image(), u);
  return new Promise((resolve) => ((img.onload = () => resolve(img.src)), (img.onerror = () => resolve(''))));
}
export const isImage = (u) => !!u && (u.startsWith('data:image/') || u.startsWith('/api/media/'));

/** Reads an image file as a data: URL. GIFs stay as they are (animated); others are scaled to fit
 * `maxW`×`maxH` and saved as WebP. Throws if the result is over `limit` bytes. */
export async function pickImage(file, { maxW, maxH, limit }) {
  let url;
  if (file.type === 'image/gif') {
    if (file.size > limit) throw new Error(`GIFs can be up to ${Math.round(limit / 1e6)} MB`);
    url = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('Could not read that file'));
      fr.readAsDataURL(file);
    });
  } else {
    const bmp = await createImageBitmap(file).catch(() => {
      throw new Error('That file is not an image Tachyon can read');
    });
    const scale = Math.min(1, maxW / bmp.width, maxH / bmp.height);
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    url = c.toDataURL('image/webp', 0.88);
  }
  if (url.length * 0.75 > limit) throw new Error(`That image is too large (up to ${Math.round(limit / 1e6)} MB)`);
  return url;
}

export function avatar(profile, size = 32) {
  const name = profile?.name || profile?.username || '?';
  const box = el('span', { class: 'avatar', style: `--s:${size}px;${profile?.accent ? `--a:${profile.accent}` : ''}`, title: name });
  if (profile?.avatar) box.append(setImg(el('img', { alt: '' }), profile.avatar));
  else box.append(name[0].toUpperCase());
  return box;
}

export function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 604800) return `${Math.round(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString();
}
export const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const spinner = () => el('span', { class: 'spinner' });
export function empty(title, text, ...actions) {
  return el('div', { class: 'empty' }, el('div', { class: 'empty-title' }, title), text ? el('div', { class: 'empty-text' }, text) : '', actions.length ? el('div', { class: 'empty-actions' }, ...actions) : '');
}
export function errorBox(err, retry) {
  return empty('Something went wrong', err?.message || String(err), ...(retry ? [el('button', { class: 'button', onclick: retry }, 'Try again')] : []));
}

/** An icon button. */
export const iconButton = (svg, title, onclick, cls = '') => el('button', { class: `icon ${cls}`, title, onclick }, icon(svg));

/** Fades a view's content in place. */
export function swap(box, ...kids) {
  box.replaceChildren(...kids);
  box.classList.remove('swap-in');
  void box.offsetWidth;
  box.classList.add('swap-in');
}

/** Reads a picked image, scales it to fit `max` px, and returns a data: URL. */
export async function imageFile(file, max = 256) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.86);
}

export function debounce(fn, ms) {
  let t = 0;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** The Tachyon comet. */
export function comet(size = 24) {
  const t = document.createElement('template');
  t.innerHTML = `<svg width="${size}" height="${size}" viewBox="-300 -124 424 331" fill="currentColor"><g transform="rotate(-25)"><path d="M0-92A92 92 0 0 1 0 92V70A70 70 0 0 0 0-70Z"/><path d="M6-92H0C-70-92-150-80-236-52C-160-62-80-70 0-70H6Z"/><path d="M6 92H0C-70 92-150 80-236 52C-160 62-80 70 0 70H6Z"/><path d="M-96-12A12 12 0 0 1-96 12C-162.5 12-238.5 3.6-286 0C-238.5-3.6-162.5-12-96-12Z"/><circle r="56"/></g></svg>`;
  return t.content.firstChild;
}

/** Sign in right where you are: a small form that creates an account or signs in. The app reopens
 * itself once you are signed in (it listens to api.onChange). */
export function signInForm(api, { title = 'Sign in', text = '', toast } = {}) {
  const code = el('input', { class: 'field', placeholder: 'Invite code', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters', hidden: true });
  let creating = false;
  const heading = el('h2', {}, title);
  const user = el('input', { class: 'field', placeholder: 'Username', autocomplete: 'username', spellcheck: 'false', autocapitalize: 'off' });
  const pass = el('input', { class: 'field', type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
  const msg = el('div', { class: 'signin-msg' });
  const go = el('button', { class: 'button primary' }, 'Sign in');
  const swap = el('button', { type: 'button', class: 'signin-swap' });
  const paint = () => {
    go.textContent = creating ? 'Create account' : 'Sign in';
    swap.replaceChildren(creating ? 'Have an account? ' : 'New here? ', el('span', {}, creating ? 'Sign in' : 'Create an account'));
    pass.autocomplete = creating ? 'new-password' : 'current-password';
    pass.placeholder = creating ? 'Password (8 or more characters)' : 'Password';
    code.hidden = !creating;
    msg.textContent = '';
  };
  swap.onclick = () => ((creating = !creating), paint(), user.focus());
  const form = el('form', { class: 'signin' }, heading, text ? el('p', {}, text) : '', code, user, pass, msg, go, swap);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!user.value.trim() || !pass.value) return (user.value.trim() ? pass : user).focus();
    go.disabled = true;
    msg.textContent = '';
    try {
      if (creating && !code.value.trim()) throw new Error('Enter your invite code');
      const p = creating ? await api.signup(user.value.trim(), pass.value, code.value.trim()) : await api.login(user.value.trim(), pass.value);
      toast?.(creating ? `Welcome to Tachyon, ${p.name}` : `Welcome back, ${p.name}`);
    } catch (err) {
      msg.textContent = err.message;
      form.classList.remove('shake');
      void form.offsetWidth;
      form.classList.add('shake');
      go.disabled = false;
    }
  });
  paint();
  setTimeout(() => user.focus(), 80);
  return el('div', { class: 'signin-wrap' }, form);
}
