// The apps in the launcher. Each loads only when first opened and runs in its own tab
// (tachyon://<id>). A module exports mount(view, ctx, args) → { title?, destroy?(), back?(), forward?() }.

export const APPS = [
  { id: 'youtube', name: 'YouTube', icon: '<rect x="2.5" y="5" width="19" height="14" rx="4.5"/><path d="M10.2 9.4v5.2l4.4-2.6z" fill="currentColor"/>', load: () => import('./youtube.js') },
  { id: 'music', name: 'Music', icon: '<path d="M9 17.5V6.6l11-2.4v11"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="15.2" r="2.5"/>', load: () => import('./music.js') },
  { id: 'ai', name: 'AI', icon: '<path d="M11 3.5c.6 4 2.5 5.9 6.5 6.5-4 .6-5.9 2.5-6.5 6.5-.6-4-2.5-5.9-6.5-6.5 4-.6 5.9-2.5 6.5-6.5z"/><path d="M18.2 15.4c.3 1.7 1 2.5 2.6 2.7-1.6.3-2.4 1-2.6 2.7-.3-1.7-1-2.4-2.7-2.7 1.7-.2 2.4-1 2.7-2.7z"/>', load: () => import('./ai.js') },
  { id: 'games', name: 'Games', icon: '<path d="M7.2 7.5h9.6a4.2 4.2 0 0 1 4.1 3.4l.9 4.6a2.6 2.6 0 0 1-4.4 2.3l-2.1-2.3H8.7l-2.1 2.3a2.6 2.6 0 0 1-4.4-2.3l.9-4.6a4.2 4.2 0 0 1 4.1-3.4z"/><path d="M8 10.5v3M6.5 12h3"/><circle cx="15.5" cy="11.2" r=".6" fill="currentColor"/><circle cx="17" cy="12.8" r=".6" fill="currentColor"/>', load: () => import('./games.js') },
  { id: 'chat', name: 'Chat', icon: '<path d="M20.5 11.6a8.1 8.1 0 0 1-11.7 7.3L4 20.3l1.4-4.5a8.1 8.1 0 1 1 15.1-4.2z"/>', load: () => import('./chat.js') },
  { id: 'notes', name: 'Notes', icon: '<path d="M14.5 3.5H6.8A1.8 1.8 0 0 0 5 5.3v13.4a1.8 1.8 0 0 0 1.8 1.8h10.4a1.8 1.8 0 0 0 1.8-1.8V8z"/><path d="M14.5 3.5V8H19M8.5 12.5h7M8.5 16h4.5"/>', load: () => import('./notes.js') },
  { id: 'code', name: 'Code', icon: '<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4"/>', load: () => import('./code.js') },
  { id: 'html', name: 'HTML', icon: '<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M3 8.5h18M10 12l-2 2.25 2 2.25M14 12l2 2.25-2 2.25"/>', load: () => import('./html.js') },
  { id: 'profile', name: 'Profile', icon: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.8 20c1.2-3.6 3.9-5.4 7.2-5.4s6 1.8 7.2 5.4"/>', load: () => import('./profile.js') },
];

export const appById = (id) => APPS.find((a) => a.id === id) || null;

/** tachyon://music/album/MPRE… → { id: 'music', path: ['album', 'MPRE…'], params } */
export function parseAppUrl(url) {
  const m = String(url).match(/^tachyon:\/\/([a-z]+)\/?([^?#]*)(\?[^#]*)?/i);
  if (!m || !appById(m[1].toLowerCase())) return null;
  return { id: m[1].toLowerCase(), path: m[2] ? m[2].split('/').map(decodeURIComponent) : [], params: new URLSearchParams(m[3] || '') };
}

/** An app icon (drawn on a 24px grid). */
export function appIcon(app, size = 20) {
  const t = document.createElement('template');
  t.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${app.icon}</svg>`;
  return t.content.firstChild;
}
