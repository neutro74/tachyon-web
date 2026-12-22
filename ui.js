// Shared UI pieces: element builder, icons, in-place updates, right-click menus, toasts.

export const $ = (s) => document.querySelector(s);
export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
};
export const icon = (d) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  return t.content.firstChild;
};
export const ICONS = {
  grid: '<rect x="2.5" y="2.5" width="4.2" height="4.2" rx="1.2"/><rect x="9.3" y="2.5" width="4.2" height="4.2" rx="1.2"/><rect x="2.5" y="9.3" width="4.2" height="4.2" rx="1.2"/><rect x="9.3" y="9.3" width="4.2" height="4.2" rx="1.2"/>',
  sparkle: '<path d="M8 2.2 9.4 6.6 13.8 8 9.4 9.4 8 13.8 6.6 9.4 2.2 8 6.6 6.6z"/>',
  edit: '<path d="M10.5 3.5 12.5 5.5 6 12H4v-2z"/>',
  back: '<path d="M10 3 5 8l5 5"/>',
  forward: '<path d="m6 3 5 5-5 5"/>',
  reload: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  code: '<path d="m5.5 4.5-3.5 3.5 3.5 3.5M10.5 4.5l3.5 3.5-3.5 3.5"/>',
  gear: '<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.6"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  arrow: '<path d="M3 8h10M9 4l4 4-4 4"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>',
  globe: '<circle cx="8" cy="8" r="5.8"/><path d="M2.4 8h11.2M8 2.2c-3 3.2-3 8.4 0 11.6M8 2.2c3 3.2 3 8.4 0 11.6"/>',
};

/** Updates `from` in place to look like `to`, so CSS transitions run instead of elements being swapped.
 * Elements keep their listeners; a focused input keeps what is being typed. */
export function morph(from, to) {
  const key = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') : null);
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName || key(from) !== key(to)) return from.replaceWith(to), to;
  if (from.nodeType === 3) {
    if (from.data !== to.data) from.data = to.data;
    return from;
  }
  if (from.nodeType !== 1) return from;
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) {
    if (name === 'value' && from === document.activeElement) continue;
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
  if ((from.tagName === 'INPUT' || from.tagName === 'SELECT') && from !== document.activeElement && from.value !== to.value) from.value = to.value;
  // Children with a data-key are matched by key (so they survive reordering), the rest by position.
  const old = [...from.childNodes];
  const byKey = new Map(old.filter(key).map((n) => [key(n), n]));
  const loose = old.filter((n) => !key(n));
  let next = 0;
  const kept = [...to.childNodes].map((n) => {
    const k = key(n);
    const match = k ? byKey.get(k) : loose[next++];
    if (k) byKey.delete(k);
    return match ? morph(match, n) : n;
  });
  for (const n of old) if (!kept.includes(n)) n.remove();
  kept.forEach((n, i) => from.childNodes[i] !== n && from.insertBefore(n, from.childNodes[i] || null));
  return from;
}

/** Records where elements are, then after `change` slides each from its old place to its new one. */
export function flip(elements, change) {
  const before = new Map([...elements].map((e) => [e, e.getBoundingClientRect()]));
  change();
  for (const [e, r] of before) {
    if (!e.isConnected) continue;
    const n = e.getBoundingClientRect();
    const dx = r.left - n.left;
    const dy = r.top - n.top;
    if (!dx && !dy) continue;
    e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }
}

/** Slides a segmented control's highlight under its selected button. */
export function slideIndicator(box) {
  const on = box.querySelector(':scope > .on');
  if (!on) return box.style.setProperty('--ind-o', '0');
  box.style.setProperty('--ind-x', `${on.offsetLeft}px`);
  box.style.setProperty('--ind-y', `${on.offsetTop}px`);
  box.style.setProperty('--ind-w', `${on.offsetWidth}px`);
  box.style.setProperty('--ind-h', `${on.offsetHeight}px`);
  box.style.setProperty('--ind-o', '1');
}


export function contextMenu(e, items) {
  closeMenu();
  const menu = el('div', { id: 'menu', role: 'menu' });
  for (const it of items) {
    if (it === '-') menu.append(el('div', { class: 'menu-sep' }));
    else if (it.node) menu.append(it.node);
    else {
      menu.append(
        el(
          'button',
          { class: 'menu-item', disabled: it.disabled ? 'true' : null, onclick: () => (closeMenu(), it.action()) },
          it.color ? el('span', { class: 'gdot', style: `--g:${it.color}` }) : '',
          el('span', { class: 'menu-label' }, it.label),
          it.keys ? el('span', { class: 'menu-keys' }, it.keys) : '',
        ),
      );
    }
  }
  for (const b of menu.querySelectorAll('[disabled="true"]')) b.disabled = true;
  [...menu.children].forEach((c, i) => c.style.setProperty('--i', i));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(e.clientX, innerWidth - r.width - 8)}px`;
  menu.style.top = `${Math.min(e.clientY, innerHeight - r.height - 8)}px`;
  requestAnimationFrame(() => menu.classList.add('on'));
  setTimeout(() => {
    addEventListener('pointerdown', onMenuOutside, true);
    addEventListener('blur', closeMenu, { once: true });
  });
}
function onMenuOutside(e) {
  if (!e.target.closest?.('#menu')) closeMenu();
}
export function closeMenu() {
  const m = $('#menu');
  removeEventListener('pointerdown', onMenuOutside, true);
  if (!m) return;
  m.id = '';
  m.classList.add('menu-closing');
  m.classList.remove('on');
  setTimeout(() => m.remove(), 180);
}


// Toast

let toastTimer = 0;
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}



/** A small centred dialog. `build(close)` returns its content; Escape or a click outside closes it. */
export function dialog(build) {
  const sheet = el('div', { class: 'sheet' });
  const close = () => {
    sheet.classList.remove('on');
    removeEventListener('keydown', onKey, true);
    setTimeout(() => sheet.remove(), 300);
  };
  const onKey = (e) => e.key === 'Escape' && (e.stopPropagation(), close());
  sheet.append(el('div', { class: 'card' }, ...[build(close)].flat()));
  sheet.addEventListener('pointerdown', (e) => e.target === sheet && close());
  addEventListener('keydown', onKey, true);
  document.body.append(sheet);
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('on')));
  return close;
}
