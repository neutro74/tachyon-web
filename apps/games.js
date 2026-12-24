// Games: the private library on the app server (only accounts it lists can open it). Each game opens
// in its own tab; the few that need cross-origin isolation open as a page of their own.

import { el, icon, ICONS } from '../ui.js';
import { empty, errorBox, media, setImg, spinner, swap, signInForm } from './common.js';

const GROUPS = [
  ['all', 'All'],
  ['emu', 'Classics'],
  ['eagler', 'Minecraft'],
  ['port', 'PC games'],
];

export async function mount(view, ctx, args) {
  const { api } = ctx;
  const root = el('div', { class: 'app games' });
  view.append(root);
  if (!api.ready || !api.signedIn) {
    root.append(api.ready ? signInForm(api, { title: 'Games', text: 'Sign in to open your game library.', toast: ctx.toast }) : empty('No app server', 'Add one in Settings → Connection.'));
    const off = api.onChange(() => api.signedIn && (off(), ctx.openApp('games', args, { here: true })));
    return { destroy: off };
  }

  let library = [];
  let group = 'all';
  let query = '';
  let frame = null;

  const q = el('input', { placeholder: 'Search games', spellcheck: 'false' });
  const chips = el('div', { class: 'chips' });
  const body = el('div', { class: 'app-body' });
  const top = el('div', { class: 'app-top' }, el('label', { class: 'app-search' }, icon(ICONS.search), q), chips);
  root.append(top, body);

  function paintChips() {
    chips.replaceChildren(...GROUPS.filter(([k]) => k === 'all' || library.some((g) => g.type === k)).map(([k, n]) => el('button', { class: `chip ${k === group ? 'on' : ''}`, onclick: () => ((group = k), paintChips(), grid()) }, n)));
  }
  function grid() {
    const words = query.toLowerCase();
    const shown = library.filter((g) => (group === 'all' || g.type === group) && (!words || `${g.title} ${g.kind} ${g.port}`.toLowerCase().includes(words)));
    swap(
      body,
      shown.length
        ? el(
            'div',
            { class: 'g-grid stagger' },
            ...shown.map((g, i) =>
              el(
                'button',
                { class: 'g-card', style: `--i:${i}`, onclick: () => play(g), title: g.about },
                el('span', { class: 'g-art' }, g.cover ? setImg(el('img', { alt: '', loading: 'lazy', onload: (e) => e.target.classList.add('ok') }), g.cover) : el('span', { class: 'g-letter' }, g.title[0])),
                el('span', { class: 'g-title' }, g.title),
                el('span', { class: 'g-sub' }, [g.port || g.kind, g.year].filter(Boolean).join(' · ')),
              ),
            ),
          )
        : empty('No games found', query ? 'Try other words.' : ''),
    );
  }

  function play(g) {
    if (g.isolated) {
      // Needs SharedArrayBuffer: it runs as a page of its own, not inside Tachyon.
      window.open(media(g.play), '_blank', 'noopener');
      return;
    }
    ctx.openApp('games', { path: [g.id] });
  }

  function show(g) {
    ctx.setTitle(g.title);
    ctx.setPath(g.id);
    top.hidden = true;
    const stage = el('div', { class: 'g-stage' });
    // Where the network blocks the app server (school filters), the game comes through Tachyon's proxy.
    if (api.mode === 'socket' && ctx.proxy) {
      const pf = ctx.proxy.frame(stage);
      pf.iframe.classList.add('g-frame');
      pf.go(media(g.play));
      frame = pf.iframe;
      frame.destroyProxied = () => pf.destroy();
    } else {
      frame = el('iframe', { class: 'g-frame', src: media(g.play), allow: 'autoplay; fullscreen; gamepad; clipboard-read; clipboard-write; pointer-lock; screen-wake-lock', allowfullscreen: '' });
      stage.append(frame);
    }
    swap(
      body,
      el(
        'div',
        { class: 'g-play' },
        el(
          'div',
          { class: 'g-bar' },
          el('button', { class: 'chip', onclick: () => (ctx.setPath(''), (top.hidden = false), (frame = null), ctx.setTitle('Games'), grid()) }, icon(ICONS.back), 'Library'),
          el('span', { class: 'g-bar-title' }, g.title),
          el('span', { class: 'spacer' }),
          el('button', { class: 'chip', onclick: () => frame?.contentWindow?.location.reload() }, icon(ICONS.reload), 'Restart'),
          el('button', { class: 'chip', onclick: () => stage.requestFullscreen?.() }, icon('<path d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3"/>'), 'Full screen'),
        ),
        stage,
      ),
    );
    frame.focus();
  }

  ctx.setTitle('Games');
  swap(body, el('div', { class: 'app-loading' }, spinner()));
  try {
    const r = await api.get('/api/games');
    if (!r.allowed) {
      swap(body, empty('The library is private', 'Your account is not on this server’s games list. Ask whoever runs it to add you.'));
      return {};
    }
    library = r.games;
    paintChips();
    const want = args.path?.[0] && library.find((g) => g.id === args.path[0]);
    if (want && !want.isolated) show(want);
    else grid();
  } catch (e) {
    swap(body, errorBox(e, () => ctx.openApp('games', {}, { here: true })));
  }
  q.addEventListener('input', () => ((query = q.value.trim()), grid()));
  return {
    navigate: (a) => {
      const g = a.path?.[0] && library.find((x) => x.id === a.path[0]);
      if (g) show(g);
    },
    destroy: () => (frame?.destroyProxied ? frame.destroyProxied() : frame?.remove()),
  };
}
