// Music: YouTube Music's catalogue through the app server. Songs play in a hidden YouTube player
// loaded through Tachyon, driven directly (it is same-origin through the proxy). A mini player
// follows you to other tabs.

import { el, icon, ICONS, dialog } from '../ui.js';
import { empty, errorBox, spinner, swap } from './common.js';
import { appById, appIcon } from './index.js';

const I = {
  play: '<path d="M5 3.2v9.6L12.6 8z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<rect x="4" y="3" width="2.8" height="10" rx="1" fill="currentColor" stroke="none"/><rect x="9.2" y="3" width="2.8" height="10" rx="1" fill="currentColor" stroke="none"/>',
  next: '<path d="M3.5 3.5v9l6.5-4.5z" fill="currentColor"/><path d="M12.5 3.5v9"/>',
  prev: '<path d="M12.5 3.5v9L6 8z" fill="currentColor"/><path d="M3.5 3.5v9"/>',
  queue: '<path d="M2.5 4h8M2.5 8h8M2.5 12h5M12 10v4.5M10 12.5h4"/>',
  lyrics: '<path d="M3 3.5h10M3 6.5h10M3 9.5h6"/><path d="M11 9v4.2"/><circle cx="10" cy="13" r="1.1"/>',
  volume: '<path d="M2.5 6v4h2.6L8.5 13V3L5.1 6z"/><path d="M11 5.6a3.4 3.4 0 0 1 0 4.8M12.8 3.8a6 6 0 0 1 0 8.4"/>',
  mute: '<path d="M2.5 6v4h2.6L8.5 13V3L5.1 6z"/><path d="m11 6 3.5 4M14.5 6 11 10"/>',
  shuffle: '<path d="M2.5 4.5h2.4c3 0 3.2 7 6.2 7h2.4M2.5 11.5h2.4c1.2 0 1.9-1 2.5-2.2M9.6 6.8c.6-1.2 1.3-2.3 2.5-2.3h1.4M12 2.8l1.7 1.7L12 6.2M12 9.8l1.7 1.7L12 13.2"/>',
};
const TYPES = [['songs', 'Songs'], ['albums', 'Albums'], ['artists', 'Artists'], ['playlists', 'Playlists']];
const artistsOf = (t) => (t.artists || []).map((a) => a.name).join(', ');
const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

export function mount(view, ctx, args) {
  const { api, toast } = ctx;
  const img = (u) => ctx.img(u);
  const root = el('div', { class: 'app music' });
  const q = el('input', { placeholder: 'Search songs, albums, artists', spellcheck: 'false' });
  const search = el('form', { class: 'app-search' }, icon(ICONS.search), q);
  const body = el('div', { class: 'app-body music-body' });
  const side = el('aside', { class: 'music-side' });
  const engineBox = el('div', { class: 'music-engine', 'aria-hidden': 'true' });
  const bar = el('div', { class: 'music-bar' });
  root.append(
    el('div', { class: 'app-top' }, el('h1', { class: 'music-logo' }, appIcon(appById('music'), 20), 'Music'), search, el('button', { class: 'chip', onclick: () => go({ view: 'library' }) }, 'Library'), el('button', { class: 'chip ai', onclick: aiPlaylist }, icon(ICONS.sparkle), 'Make a playlist')),
    el('div', { class: 'music-mid' }, body, side),
    bar,
    engineBox,
  );
  view.append(root);
  if (!api.ready) {
    body.append(empty('No app server', 'Music runs on your app server. Add its address in Settings → Connection.'));
    return {};
  }

  // Navigation
  const history = [];
  let at = -1;
  let busy = null;
  function go(state, push = true) {
    if (push) {
      history.splice(at + 1);
      history.push(state);
      at = history.length - 1;
    }
    busy?.abort();
    busy = new AbortController();
    body.scrollTop = 0;
    ctx.setPath(state.view === 'home' ? '' : [state.view, state.id || state.q].filter(Boolean).map(encodeURIComponent).join('/'));
    if (state.view === 'search') results(state.q, state.type || 'songs');
    else if (state.view === 'album' || state.view === 'playlist') collection(state.view, state.id);
    else if (state.view === 'artist') artist(state.id);
    else if (state.view === 'library') library();
    else home();
  }
  const loading = () => swap(body, el('div', { class: 'app-loading' }, spinner()));
  const fail = (e) => e.name !== 'AbortError' && swap(body, errorBox(e, () => go(history[at], false)));

  const songRow = (t, i, list) =>
    el(
      'button',
      { class: `m-row ${now?.id === t.id ? 'on' : ''}`, 'data-id': t.id, style: `--i:${i}`, onclick: () => playList(list, i) },
      el('span', { class: 'm-art' }, el('img', { src: img(t.thumb), alt: '', loading: 'lazy' }), el('span', { class: 'm-art-play' }, icon(I.play))),
      el('span', { class: 'm-row-text' }, el('span', { class: 'm-title' }, t.title), el('span', { class: 'm-sub' }, [artistsOf(t), t.album?.name].filter(Boolean).join(' · '))),
      el('span', { class: 'm-dur' }, t.duration || ''),
    );
  const tile = (it, i) =>
    el(
      'button',
      { class: `m-tile ${it.type === 'artist' ? 'round' : ''}`, style: `--i:${i}`, onclick: () => (it.type === 'song' ? playList([it], 0, true) : go({ view: it.type, id: it.id })) },
      el('span', { class: 'm-tile-art' }, el('img', { src: img(it.thumb), alt: '', loading: 'lazy', onload: (e) => e.target.classList.add('ok') }), it.type === 'song' ? el('span', { class: 'm-art-play' }, icon(I.play)) : ''),
      el('span', { class: 'm-title' }, it.title || it.name),
      el('span', { class: 'm-sub' }, it.subtitle || artistsOf(it)),
    );

  async function home() {
    ctx.setTitle('Music');
    loading();
    try {
      const shelves = await api.get('/api/music/home', { signal: busy.signal });
      swap(
        body,
        el(
          'div',
          { class: 'm-page' },
          ...shelves.map((s) => {
            const songs = s.items.filter((x) => x.type === 'song');
            return el('section', { class: 'm-shelf' }, el('h2', {}, s.title), songs.length > s.items.length / 2 ? el('div', { class: 'm-songs-grid stagger' }, ...songs.slice(0, 12).map((t, i) => songRow(t, i, songs))) : el('div', { class: 'm-tiles stagger' }, ...s.items.map(tile)));
          }),
        ),
      );
    } catch (e) {
      fail(e);
    }
  }

  async function results(query, type) {
    ctx.setTitle(`${query} · Music`);
    q.value = query;
    loading();
    try {
      const items = await api.get(`/api/music/search?type=${type}&q=${encodeURIComponent(query)}`, { signal: busy.signal });
      const chips = el('div', { class: 'chips' }, ...TYPES.map(([k, n]) => el('button', { class: `chip ${k === type ? 'on' : ''}`, onclick: () => go({ view: 'search', q: query, type: k }) }, n)));
      const songs = items.filter((x) => x.type === 'song');
      swap(body, el('div', { class: 'm-page' }, chips, !items.length ? empty('Nothing found', 'Try different words.') : type === 'songs' ? el('div', { class: 'm-list stagger' }, ...songs.map((t, i) => songRow(t, i, songs))) : el('div', { class: 'm-tiles wrap stagger' }, ...items.map(tile))));
    } catch (e) {
      fail(e);
    }
  }

  async function collection(kind, id) {
    loading();
    try {
      const c = await api.get(`/api/music/${kind}/${encodeURIComponent(id)}`, { signal: busy.signal });
      ctx.setTitle(`${c.title} · Music`);
      swap(
        body,
        el(
          'div',
          { class: 'm-page' },
          el(
            'div',
            { class: 'm-hero' },
            el('img', { src: img(c.thumb), alt: '' }),
            el('div', {}, el('div', { class: 'm-kind' }, kind), el('h2', {}, c.title), el('div', { class: 'muted' }, c.subtitle), el('div', { class: 'm-hero-actions' }, el('button', { class: 'button primary', onclick: () => playList(c.tracks, 0) }, 'Play'), el('button', { class: 'button', onclick: () => playList(shuffle(c.tracks), 0) }, 'Shuffle'), el('button', { class: 'button', onclick: () => savePlaylist(c.title, c.tracks) }, 'Save'))),
          ),
          el('div', { class: 'm-list stagger' }, ...c.tracks.map((t, i) => songRow({ ...t, thumb: t.thumb || c.thumb }, i, c.tracks))),
        ),
      );
    } catch (e) {
      fail(e);
    }
  }

  async function artist(id) {
    loading();
    try {
      const a = await api.get(`/api/music/artist/${encodeURIComponent(id)}`, { signal: busy.signal });
      ctx.setTitle(`${a.name} · Music`);
      swap(
        body,
        el(
          'div',
          { class: 'm-page' },
          el('div', { class: 'm-hero artist' }, el('img', { src: img(a.thumb), alt: '' }), el('div', {}, el('div', { class: 'm-kind' }, 'Artist'), el('h2', {}, a.name), el('div', { class: 'm-hero-actions' }, el('button', { class: 'button primary', onclick: () => playList(a.songs, 0) }, 'Play'), el('button', { class: 'button', onclick: () => a.songs[0] && radio(a.songs[0]) }, 'Radio')))),
          a.songs.length ? el('section', { class: 'm-shelf' }, el('h2', {}, 'Songs'), el('div', { class: 'm-list stagger' }, ...a.songs.map((t, i) => songRow(t, i, a.songs)))) : '',
          a.albums?.length ? el('section', { class: 'm-shelf' }, el('h2', {}, 'Albums'), el('div', { class: 'm-tiles stagger' }, ...a.albums.map(tile))) : '',
          a.description ? el('p', { class: 'muted m-about' }, a.description.slice(0, 600)) : '',
        ),
      );
    } catch (e) {
      fail(e);
    }
  }

  let playlists = [];
  api.load('playlists').then((v) => (playlists = Array.isArray(v) ? v : []));
  async function library() {
    ctx.setTitle('Library · Music');
    playlists = (await api.load('playlists')) || playlists;
    swap(
      body,
      el(
        'div',
        { class: 'm-page' },
        el('h2', { class: 'm-h' }, 'Your playlists'),
        playlists.length
          ? el(
              'div',
              { class: 'm-tiles wrap stagger' },
              ...playlists.map((p, i) =>
                el(
                  'button',
                  { class: 'm-tile', style: `--i:${i}`, onclick: () => openSaved(p), oncontextmenu: (e) => (e.preventDefault(), confirm(`Delete “${p.name}”?`) && ((playlists = playlists.filter((x) => x !== p)), api.save('playlists', playlists), library())) },
                  el('span', { class: 'm-tile-art' }, el('img', { src: img(p.tracks[0]?.thumb), alt: '', onload: (e) => e.target.classList.add('ok') })),
                  el('span', { class: 'm-title' }, p.name),
                  el('span', { class: 'm-sub' }, `${p.tracks.length} songs${p.ai ? ' · made with AI' : ''}`),
                ),
              ),
            )
          : empty('No playlists yet', 'Save an album or ask AI to make you one.', el('button', { class: 'button primary', onclick: aiPlaylist }, 'Make a playlist')),
      ),
    );
  }
  function openSaved(p) {
    swap(body, el('div', { class: 'm-page' }, el('div', { class: 'm-hero' }, el('img', { src: img(p.tracks[0]?.thumb), alt: '' }), el('div', {}, el('div', { class: 'm-kind' }, 'Playlist'), el('h2', {}, p.name), el('div', { class: 'm-hero-actions' }, el('button', { class: 'button primary', onclick: () => playList(p.tracks, 0) }, 'Play'), el('button', { class: 'button', onclick: () => playList(shuffle(p.tracks), 0) }, 'Shuffle')))), el('div', { class: 'm-list stagger' }, ...p.tracks.map((t, i) => songRow(t, i, p.tracks)))));
  }
  function savePlaylist(name, tracks, ai = false) {
    playlists = [{ name, tracks: tracks.map(({ id, title, artists, thumb, duration }) => ({ id, title, artists, thumb, duration })), ai, created: Date.now() }, ...playlists.filter((p) => p.name !== name)].slice(0, 100);
    api.save('playlists', playlists);
    toast(`Saved “${name}”`);
  }

  function aiPlaylist() {
    if (!api.signedIn) return toast('Sign in to use Tachyon AI');
    dialog((close) => {
      const prompt = el('input', { placeholder: 'e.g. rainy day study music, 2000s pop bangers' });
      const status = el('div', { class: 'muted small' });
      const go_ = el('button', { class: 'button primary' }, 'Make it');
      const form = el('form', { class: 'form' }, el('h3', {}, 'Make a playlist with AI'), el('label', {}, el('span', {}, 'What do you want to hear?'), prompt), status, el('div', { class: 'actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'button', onclick: close }, 'Cancel'), go_));
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (!prompt.value.trim()) return prompt.focus();
        go_.disabled = true;
        status.replaceChildren(spinner(), ' Picking songs…');
        try {
          const text = await api.complete('playlist', [{ role: 'user', content: prompt.value.trim() }]);
          const plan = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
          const tracks = [];
          let n = 0;
          await Promise.all(
            plan.songs.slice(0, 25).map(async (s, i) => {
              const hits = await api.get(`/api/music/search?type=songs&q=${encodeURIComponent(`${s.title} ${s.artist}`)}`).catch(() => []);
              if (hits[0]) tracks[i] = hits[0];
              status.textContent = `Finding songs… ${++n}/${Math.min(25, plan.songs.length)}`;
            }),
          );
          const list = tracks.filter(Boolean);
          if (!list.length) throw new Error('Could not find those songs');
          savePlaylist(plan.name || prompt.value.trim(), list, true);
          close();
          openSaved(playlists[0]);
          playList(list, 0);
        } catch (err) {
          status.textContent = err.message;
          go_.disabled = false;
        }
      };
      setTimeout(() => prompt.focus(), 60);
      return form;
    });
  }

  // Playback
  let queue = [];
  let index = -1;
  let now = null;
  let frame = null;
  let video = null;
  let playing = false;
  let volume = Number(localStorage.getItem('tachyon:music:volume') || 1);
  let panel = 'queue';
  const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);

  function playList(list, i, withRadio = false) {
    queue = list.filter((t) => t?.id);
    index = Math.max(0, queue.indexOf(list[i]));
    load();
    if (withRadio || queue.length === 1) radio(queue[index], true);
  }
  async function radio(t, append = false) {
    try {
      const more = await api.get(`/api/music/next/${t.id}`);
      const fresh = more.filter((x) => !queue.some((y) => y.id === x.id));
      if (append) queue.push(...fresh);
      else ((queue = [t, ...fresh]), (index = 0), load());
      renderSide();
    } catch {}
  }

  function load() {
    now = queue[index];
    if (!now) return;
    video = null;
    renderBar();
    renderSide();
    for (const r of body.querySelectorAll('.m-row')) r.classList.toggle('on', r.dataset.id === now.id);
    if (!ctx.proxy) return toast('Not connected to a relay');
    const url = `https://www.youtube.com/embed/${now.id}?autoplay=1&controls=0&rel=0&playsinline=1`;
    const p = frame?.window?.document?.querySelector('#movie_player');
    if (p?.loadVideoById) {
      try {
        p.loadVideoById(now.id);
        attach();
        return;
      } catch {}
    }
    frame?.destroy();
    frame = ctx.proxy.frame(engineBox);
    frame.on('load', attach);
    frame.go(url, { referrer: `${location.origin}/` });
    mediaSession();
  }
  let attachTimer = 0;
  function attach() {
    clearInterval(attachTimer);
    const started = Date.now();
    attachTimer = setInterval(() => {
      let v = null;
      try {
        v = frame.window.document.querySelector('video');
      } catch {}
      if (v && v !== video) {
        video = v;
        v.volume = volume;
        v.addEventListener('timeupdate', tick);
        v.addEventListener('play', () => ((playing = true), paintPlay()));
        v.addEventListener('pause', () => ((playing = false), paintPlay()));
        v.addEventListener('ended', next);
        v.play().catch(() => {});
        playing = !v.paused;
        paintPlay();
      }
      if (video?.currentTime > 0 || Date.now() - started > 20000) clearInterval(attachTimer);
    }, 300);
    mediaSession();
  }
  function toggle() {
    if (!video) return now && load();
    video.paused ? video.play() : video.pause();
  }
  function next() {
    if (index < queue.length - 1) ((index += 1), load());
    else if (now) radio(now, true).then(() => index < queue.length - 1 && ((index += 1), load()));
  }
  function prev() {
    if (video && video.currentTime > 4) return void (video.currentTime = 0);
    if (index > 0) ((index -= 1), load());
  }

  // Player bar
  const art = el('img', { class: 'mb-art', alt: '' });
  const title = el('div', { class: 'mb-title' });
  const sub = el('div', { class: 'mb-sub' });
  const playBtn = el('button', { class: 'mb-play', title: 'Play (Space)', onclick: toggle });
  const seek = el('input', { type: 'range', class: 'mb-seek', min: '0', max: '1000', value: '0' });
  const cur = el('span', { class: 'mb-time' }, '0:00');
  const dur = el('span', { class: 'mb-time' }, '0:00');
  const vol = el('input', { type: 'range', class: 'mb-vol', min: '0', max: '1', step: '0.01', value: String(volume) });
  const volIcon = el('button', { class: 'icon', title: 'Mute' });
  let seeking = false;
  seek.addEventListener('input', () => ((seeking = true), (cur.textContent = fmt((seek.value / 1000) * (video?.duration || 0)))));
  seek.addEventListener('change', () => {
    if (video?.duration) video.currentTime = (seek.value / 1000) * video.duration;
    seeking = false;
  });
  vol.addEventListener('input', () => {
    volume = Number(vol.value);
    localStorage.setItem('tachyon:music:volume', String(volume));
    if (video) video.volume = volume;
    paintVol();
  });
  volIcon.onclick = () => {
    volume = volume > 0 ? 0 : 1;
    vol.value = String(volume);
    if (video) video.volume = volume;
    paintVol();
  };
  const paintVol = () => {
    volIcon.replaceChildren(icon(volume ? I.volume : I.mute));
    vol.style.setProperty('--p', `${volume * 100}%`);
  };
  const paintPlay = () => {
    playBtn.replaceChildren(icon(playing ? I.pause : I.play));
    root.classList.toggle('playing', playing);
    mini.classList.toggle('playing', playing);
    miniPlay.replaceChildren(icon(playing ? I.pause : I.play));
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  };
  function tick() {
    if (!video) return;
    const p = video.duration ? video.currentTime / video.duration : 0;
    if (!seeking) {
      seek.value = String(Math.round(p * 1000));
      cur.textContent = fmt(video.currentTime);
    }
    seek.style.setProperty('--p', `${p * 100}%`);
    dur.textContent = fmt(video.duration);
    miniBar.style.transform = `scaleX(${p})`;
    if (panel === 'lyrics' && lyricLines.length) syncLyrics();
  }
  function renderBar() {
    if (!now) return bar.classList.remove('on');
    bar.classList.add('on');
    art.src = img(now.thumb);
    title.textContent = now.title;
    sub.textContent = artistsOf(now);
    ctx.setTitle(`${now.title} · Music`);
    miniArt.src = img(now.thumb);
    miniTitle.textContent = now.title;
    miniSub.textContent = artistsOf(now);
    showMini();
  }
  bar.append(
    el('div', { class: 'mb-now' }, art, el('div', { class: 'mb-text' }, title, sub)),
    el('div', { class: 'mb-center' }, el('div', { class: 'mb-controls' }, el('button', { class: 'icon', title: 'Shuffle', onclick: () => ((queue = [now, ...shuffle(queue.filter((t) => t !== now))]), (index = 0), renderSide()) }, icon(I.shuffle)), el('button', { class: 'icon', title: 'Previous', onclick: prev }, icon(I.prev)), playBtn, el('button', { class: 'icon', title: 'Next', onclick: next }, icon(I.next)), el('span', { class: 'mb-gap' })), el('div', { class: 'mb-progress' }, cur, seek, dur)),
    el('div', { class: 'mb-right' }, el('button', { class: 'icon', title: 'Lyrics', onclick: () => setPanel('lyrics') }, icon(I.lyrics)), el('button', { class: 'icon', title: 'Queue', onclick: () => setPanel('queue') }, icon(I.queue)), volIcon, vol),
  );
  paintVol();

  // Queue and lyrics
  let lyricLines = [];
  function setPanel(p) {
    panel = panel === p && root.classList.contains('side-open') ? '' : p;
    root.classList.toggle('side-open', !!panel);
    renderSide();
  }
  async function renderSide() {
    if (panel === 'queue') {
      side.replaceChildren(el('h3', {}, 'Up next'), el('div', { class: 'm-list compact' }, ...queue.map((t, i) => songRow(t, i, queue))));
      side.querySelector('.m-row.on')?.scrollIntoView({ block: 'nearest' });
    } else if (panel === 'lyrics') {
      side.replaceChildren(el('h3', {}, 'Lyrics'), el('div', { class: 'app-loading rel' }, spinner()));
      if (!now) return side.replaceChildren(el('h3', {}, 'Lyrics'), el('p', { class: 'muted' }, 'Play something first.'));
      const id = now.id;
      const l = await api.get(`/api/music/lyrics/${id}`).catch(() => ({ text: null }));
      if (now?.id !== id || panel !== 'lyrics') return;
      lyricLines = (l.text || '').split('\n');
      side.replaceChildren(el('h3', {}, 'Lyrics'), l.text ? el('div', { class: 'm-lyrics' }, ...lyricLines.map((t) => el('p', {}, t || ' '))) : el('p', { class: 'muted' }, 'No lyrics for this song.'), l.source ? el('p', { class: 'muted small' }, l.source) : '');
    }
  }
  function syncLyrics() {
    // Plain lyrics have no timing: follow the song's progress so the right part stays in view.
    const box = side.querySelector('.m-lyrics');
    if (!box || !video?.duration) return;
    const p = video.currentTime / video.duration;
    const i = Math.min(lyricLines.length - 1, Math.floor(p * lyricLines.length * 1.05));
    [...box.children].forEach((n, j) => n.classList.toggle('near', Math.abs(j - i) < 3));
  }

  // The mini player, shown over other tabs while something plays
  const miniArt = el('img', { alt: '' });
  const miniTitle = el('div', { class: 'mini-title' });
  const miniSub = el('div', { class: 'mini-sub' });
  const miniPlay = el('button', { class: 'icon', title: 'Play', onclick: (e) => (e.stopPropagation(), toggle()) });
  const miniBar = el('div', { class: 'mini-progress' });
  const mini = el('div', { class: 'mini-player', onclick: () => ctx.focus() }, miniArt, el('div', { class: 'mini-text' }, miniTitle, miniSub), el('button', { class: 'icon', title: 'Previous', onclick: (e) => (e.stopPropagation(), prev()) }, icon(I.prev)), miniPlay, el('button', { class: 'icon', title: 'Next', onclick: (e) => (e.stopPropagation(), next()) }, icon(I.next)), miniBar);
  document.body.append(mini);
  const showMini = () => mini.classList.toggle('on', !!now && !ctx.active);
  document.addEventListener('tachyon:tab', showMini);

  function mediaSession() {
    if (!('mediaSession' in navigator) || !now) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: now.title, artist: artistsOf(now), album: now.album?.name || '', artwork: [{ src: img(now.thumb), sizes: '544x544' }] });
    navigator.mediaSession.setActionHandler('play', toggle);
    navigator.mediaSession.setActionHandler('pause', toggle);
    navigator.mediaSession.setActionHandler('nexttrack', next);
    navigator.mediaSession.setActionHandler('previoustrack', prev);
  }

  const onKey = (e) => {
    if (!ctx.active || e.target.closest?.('input, textarea')) return;
    if (e.code === 'Space') (e.preventDefault(), toggle());
  };
  addEventListener('keydown', onKey);

  search.addEventListener('submit', (e) => {
    e.preventDefault();
    if (q.value.trim()) go({ view: 'search', q: q.value.trim() });
    q.blur();
  });

  const fromArgs = (a) => {
    const [kind, id] = a.path || [];
    if (['album', 'playlist', 'artist'].includes(kind) && id) return { view: kind, id };
    if (kind === 'search' && id) return { view: 'search', q: id };
    if (kind === 'library') return { view: 'library' };
    if (a.q) return { view: 'search', q: a.q };
    return { view: 'home' };
  };
  go(fromArgs(args));
  if (args.play) playList([args.play], 0, true);
  paintPlay();
  return {
    navigate: (a) => (a.play ? playList([a.play], 0, true) : go(fromArgs(a))),
    back: () => at > 0 && go(history[--at], false),
    forward: () => at < history.length - 1 && go(history[++at], false),
    destroy: () => {
      clearInterval(attachTimer);
      frame?.destroy();
      mini.remove();
      document.removeEventListener('tachyon:tab', showMini);
      removeEventListener('keydown', onKey);
      if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    },
  };
}
