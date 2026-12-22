// Shared UI pieces: element builder, icons, right-click menus, toasts, Markdown.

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
};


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

