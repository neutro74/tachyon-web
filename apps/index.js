// The apps in the launcher. Each loads only when first opened and runs in its own tab
// (tachyon://<id>). A module exports mount(view, ctx, args) → { title?, destroy?(), back?(), forward?() }.

export const APPS = [
  { id: 'youtube', name: 'YouTube', color: '#ff4e45', icon: '<rect x="2" y="3.5" width="12" height="9" rx="2.6"/><path d="m6.8 6.2 3 1.8-3 1.8z" fill="currentColor"/>', load: () => import('./youtube.js') },
  { id: 'music', name: 'Music', color: '#ff5d8f', icon: '<path d="M6 12.2V3.6l7-1.3v8.4"/><circle cx="4.4" cy="12.2" r="1.7"/><circle cx="11.4" cy="10.7" r="1.7"/>', load: () => import('./music.js') },
  { id: 'ai', name: 'AI', color: '#b48cff', icon: '<path d="M8 2.2 9.4 6.6 13.8 8 9.4 9.4 8 13.8 6.6 9.4 2.2 8 6.6 6.6z"/>', load: () => import('./ai.js') },
  { id: 'chat', name: 'Chat', color: '#3ddc97', icon: '<path d="M2.6 4.4a2 2 0 0 1 2-2h6.8a2 2 0 0 1 2 2v4.4a2 2 0 0 1-2 2H7.2l-3 2.6v-2.6h0a1.6 1.6 0 0 1-1.6-1.6z"/>', load: () => import('./chat.js') },
  { id: 'html', name: 'HTML', color: '#ffb21f', icon: '<rect x="2" y="2.6" width="12" height="10.8" rx="2"/><path d="M2 5.6h12M6.4 8.4 5 9.8l1.4 1.4M9.6 8.4 11 9.8l-1.4 1.4"/>', load: () => import('./html.js') },
  { id: 'code', name: 'Code', color: '#7aa2ff', icon: '<path d="m5.5 4.5-3.5 3.5 3.5 3.5M10.5 4.5l3.5 3.5-3.5 3.5M9 3 7 13"/>', load: () => import('./code.js') },
  { id: 'notes', name: 'Notes', color: '#4fd8ff', icon: '<path d="M4 2.4h5.6L12.4 5.2v8.4H4z"/><path d="M9.4 2.4v3h3M6 8.2h4.4M6 10.6h3"/>', load: () => import('./notes.js') },
  { id: 'profile', name: 'Profile', color: '#9aa0a6', icon: '<circle cx="8" cy="5.6" r="2.8"/><path d="M2.8 13.6c.8-2.6 2.8-3.8 5.2-3.8s4.4 1.2 5.2 3.8"/>', load: () => import('./profile.js') },
];

export const appById = (id) => APPS.find((a) => a.id === id) || null;

/** tachyon://music/album/MPRE… → { id: 'music', path: ['album', 'MPRE…'], params } */
export function parseAppUrl(url) {
  const m = String(url).match(/^tachyon:\/\/([a-z]+)\/?([^?#]*)(\?[^#]*)?/i);
  if (!m || !appById(m[1].toLowerCase())) return null;
  return { id: m[1].toLowerCase(), path: m[2] ? m[2].split('/').map(decodeURIComponent) : [], params: new URLSearchParams(m[3] || '') };
}
