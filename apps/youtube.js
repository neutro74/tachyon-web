// YouTube: browse and search through the app server's YouTube API; videos play in YouTube's own
// player, loaded through Tachyon.

import { el, icon, ICONS } from '../ui.js';
import { debounce, empty, errorBox, md, setMd, spinner, swap } from './common.js';

const TOPIC_NAMES = { popular: 'Popular', music: 'Music', gaming: 'Gaming', news: 'News', sports: 'Sports', learning: 'Learning', science: 'Science', tech: 'Tech', comedy: 'Comedy', cooking: 'Cooking' };

export function mount(view, ctx, args) {
  const { api, toast } = ctx;
  const root = el('div', { class: 'app yt' });
  const q = el('input', { placeholder: 'Search YouTube', spellcheck: 'false' });
  const suggest = el('div', { class: 'yt-suggest' });
  const search = el('form', { class: 'app-search' }, icon(ICONS.search), q);
  const body = el('div', { class: 'app-body' });
  root.append(el('div', { class: 'app-top' }, el('h1', { class: 'yt-logo' }, el('span', { class: 'yt-play' }, icon('<path d="m6 4.6 5 3.4-5 3.4z" fill="currentColor"/>')), 'YouTube'), el('div', { class: 'yt-search-wrap' }, search, suggest)), body);
  view.append(root);
  if (!api.ready) {
    body.append(empty('No app server', 'YouTube search runs on your app server. Add its address in Settings → Connection.'));
    return {};
  }

  const history = [];
  let at = -1;
  let player = null;
  let busy = null;

  function go(state, push = true) {
    if (push) {
      history.splice(at + 1);
      history.push(state);
      at = history.length - 1;
    }
    busy?.abort();
    busy = new AbortController();
    player?.destroy();
    player = null;
    body.scrollTop = 0;
    const path = state.view === 'watch' ? `watch/${state.id}` : state.view === 'channel' ? `channel/${state.id}` : state.view === 'search' ? `search/${encodeURIComponent(state.q)}` : '';
    ctx.setPath(path);
    if (state.view === 'watch') watch(state.id);
    else if (state.view === 'channel') channel(state.id);
    else if (state.view === 'search') results(state.q);
    else home(state.topic || 'popular');
  }

  const img = (u) => ctx.img(u);
  const card = (v, i = 0) =>
    el(
      'button',
      { class: 'yt-card', style: `--i:${i}`, onclick: () => go({ view: 'watch', id: v.id }), oncontextmenu: (e) => (e.preventDefault(), ctx.open(`https://www.youtube.com/watch?v=${v.id}`)) },
      el('span', { class: 'yt-thumb' }, el('img', { src: img(v.thumb), alt: '', loading: 'lazy', onload: (e) => e.target.classList.add('ok') }), v.duration || v.live ? el('span', { class: `yt-dur ${v.live ? 'live' : ''}` }, v.live ? 'LIVE' : v.duration) : ''),
      el(
        'span',
        { class: 'yt-meta' },
        v.channel?.avatar ? el('img', { class: 'yt-ch-av', src: img(v.channel.avatar), alt: '', loading: 'lazy' }) : '',
        el('span', { class: 'yt-text' }, el('span', { class: 'yt-title' }, v.title), el('span', { class: 'yt-sub' }, v.channel?.name || ''), el('span', { class: 'yt-sub' }, [v.views, v.published].filter(Boolean).join(' · '))),
      ),
    );
  const grid = (items) => el('div', { class: 'yt-grid stagger' }, ...items.map(card));
  const loading = () => swap(body, el('div', { class: 'app-loading' }, spinner()));
  const more = (next, load, box) => {
    if (!next) return '';
    const b = el('button', { class: 'button yt-more' }, 'Load more');
    const io = new IntersectionObserver((e) => e[0].isIntersecting && b.click(), { root: body, rootMargin: '600px' });
    b.onclick = async () => {
      io.disconnect();
      b.replaceChildren(spinner());
      try {
        const r = await load(next);
        const g = box.querySelector('.yt-grid');
        r.items.filter((x) => x.type === 'video' || !x.type).forEach((v, i) => g.append(card(v, i)));
        b.replaceWith(more(r.next, load, box));
      } catch (e) {
        b.textContent = 'Try again';
      }
    };
    requestAnimationFrame(() => io.observe(b));
    return b;
  };

  async function home(topic) {
    ctx.setTitle('YouTube');
    loading();
    try {
      const r = await api.get(`/api/yt/home?topic=${topic}`, { signal: busy.signal });
      const chips = el('div', { class: 'chips yt-chips' }, ...r.topics.map((t) => el('button', { class: `chip ${t === r.topic ? 'on' : ''}`, onclick: () => go({ view: 'home', topic: t }) }, TOPIC_NAMES[t] || t)));
      const box = el('div', { class: 'yt-page' }, chips, grid(r.items));
      box.append(more(r.next, (n) => api.get(`/api/yt/search?next=${encodeURIComponent(n)}`), box));
      swap(body, box);
    } catch (e) {
      if (e.name !== 'AbortError') swap(body, errorBox(e, () => go(history[at], false)));
    }
  }

  async function results(query) {
    ctx.setTitle(`${query} · YouTube`);
    q.value = query;
    loading();
    try {
      const r = await api.get(`/api/yt/search?q=${encodeURIComponent(query)}`, { signal: busy.signal });
      const channels = r.items.filter((x) => x.type === 'channel');
      const box = el(
        'div',
        { class: 'yt-page' },
        channels.length
          ? el('div', { class: 'yt-channels' }, ...channels.slice(0, 3).map((c) => el('button', { class: 'yt-channel-card', onclick: () => go({ view: 'channel', id: c.id }) }, el('img', { src: img(c.avatar), alt: '' }), el('span', {}, el('strong', {}, c.name), el('span', { class: 'muted small' }, c.subscribers)))))
          : '',
        r.items.some((x) => x.type === 'video') ? grid(r.items.filter((x) => x.type === 'video')) : empty('No videos found', 'Try different words.'),
      );
      box.append(more(r.next, (n) => api.get(`/api/yt/search?next=${encodeURIComponent(n)}`), box));
      swap(body, box);
    } catch (e) {
      if (e.name !== 'AbortError') swap(body, errorBox(e, () => go(history[at], false)));
    }
  }

  async function watch(id) {
    const stage = el('div', { class: 'yt-player' }, el('div', { class: 'app-loading' }, spinner()));
    const info = el('div', { class: 'yt-info' }, el('div', { class: 'yt-skeleton' }));
    const side = el('div', { class: 'yt-related' });
    swap(body, el('div', { class: 'yt-watch' }, el('div', { class: 'yt-main' }, stage, info), side));
    if (ctx.proxy) {
      player = ctx.proxy.frame(stage);
      player.iframe.classList.add('yt-frame');
      player.on('load', () => stage.querySelector('.app-loading')?.remove());
      player.go(`https://www.youtube.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`, { referrer: `${location.origin}/` });
    } else stage.replaceChildren(empty('Not connected', 'Videos play through your relay.'));
    try {
      const v = await api.get(`/api/yt/video/${id}`, { signal: busy.signal });
      ctx.setTitle(v.title);
      const desc = el('div', { class: 'yt-desc collapsed' }, el('div', { class: 'yt-desc-meta' }, [v.views, v.relative || v.published].filter(Boolean).join(' · ')), el('div', { class: 'yt-desc-text' }, v.description));
      desc.onclick = () => desc.classList.remove('collapsed');
      const summary = el('div', { class: 'yt-summary', hidden: true });
      const summarize = el('button', { class: 'chip yt-ai' }, icon(ICONS.sparkle), 'Summarize');
      summarize.onclick = async () => {
        if (!api.signedIn) return toast('Sign in to use Tachyon AI');
        summarize.disabled = true;
        summary.hidden = false;
        summary.replaceChildren(spinner());
        try {
          const t = v.hasTranscript ? (await api.get(`/api/yt/transcript/${id}`)).text : null;
          const box = md('');
          summary.replaceChildren(box);
          await api.stream('video', [{ role: 'user', content: 'Summarize this video.' }], { context: `Title: ${v.title}\nChannel: ${v.channel.name}\nDescription: ${v.description.slice(0, 4000)}${t ? `\nTranscript: ${t.slice(0, 30000)}` : ''}`, onText: (x) => setMd(box, x) });
        } catch (e) {
          summary.replaceChildren(el('span', { class: 'muted' }, e.message));
        }
        summarize.disabled = false;
      };
      swap(
        info,
        el('h2', { class: 'yt-h' }, v.title),
        el(
          'div',
          { class: 'yt-row' },
          el('button', { class: 'yt-owner', onclick: () => v.channel.id && go({ view: 'channel', id: v.channel.id }) }, v.channel.avatar ? el('img', { src: img(v.channel.avatar), alt: '' }) : '', el('span', {}, el('strong', {}, v.channel.name), el('span', { class: 'muted small' }, v.channel.subscribers))),
          el('span', { class: 'spacer' }),
          summarize,
          el('button', { class: 'chip', onclick: () => ctx.open(`https://www.youtube.com/watch?v=${id}`) }, 'Open on YouTube'),
          el('button', { class: 'chip', onclick: () => ctx.openApp('music', { play: { id, title: v.title, artists: [{ name: v.channel.name }], thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } }) }, 'Play in Music'),
        ),
        summary,
        desc,
      );
      side.replaceChildren(el('div', { class: 'stagger yt-rel-list' }, ...v.related.slice(0, 24).map((r, i) => card(r, i))));
    } catch (e) {
      if (e.name !== 'AbortError') info.replaceChildren(el('div', { class: 'muted' }, e.message));
    }
  }

  async function channel(id) {
    loading();
    try {
      const c = await api.get(`/api/yt/channel/${id}`, { signal: busy.signal });
      ctx.setTitle(`${c.name} · YouTube`);
      const box = el(
        'div',
        { class: 'yt-page' },
        c.banner ? el('div', { class: 'yt-banner', style: `background-image:url("${img(c.banner)}")` }) : '',
        el('div', { class: 'yt-ch-head' }, c.avatar ? el('img', { src: img(c.avatar), alt: '' }) : '', el('div', {}, el('h2', {}, c.name), el('div', { class: 'muted small' }, c.stats.join(' · ')), el('div', { class: 'yt-ch-desc muted' }, c.description.slice(0, 220)))),
        c.videos.length ? grid(c.videos) : empty('No videos', ''),
      );
      box.append(more(c.next, (n) => api.get(`/api/yt/channel/${id}?next=${encodeURIComponent(n)}`).then((r) => ({ items: r.videos, next: r.next })), box));
      swap(body, box);
    } catch (e) {
      if (e.name !== 'AbortError') swap(body, errorBox(e, () => go(history[at], false)));
    }
  }

  // Search box with suggestions
  let pick = -1;
  const showSuggest = debounce(async () => {
    const text = q.value.trim();
    if (!text) return suggest.classList.remove('on');
    try {
      const list = await api.get(`/api/yt/suggest?q=${encodeURIComponent(text)}`);
      if (q.value.trim() !== text || document.activeElement !== q) return;
      pick = -1;
      suggest.replaceChildren(...list.slice(0, 8).map((s) => el('button', { type: 'button', onpointerdown: (e) => (e.preventDefault(), (q.value = s), submit()) }, icon(ICONS.search), s)));
      suggest.classList.toggle('on', list.length > 0);
    } catch {}
  }, 140);
  q.addEventListener('input', showSuggest);
  q.addEventListener('blur', () => suggest.classList.remove('on'));
  q.addEventListener('keydown', (e) => {
    const items = [...suggest.children];
    if (!suggest.classList.contains('on') || !items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      pick = (pick + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((b, i) => b.classList.toggle('on', i === pick));
      q.value = items[pick].textContent;
    }
  });
  const submit = () => {
    suggest.classList.remove('on');
    const text = q.value.trim();
    if (!text) return;
    const id = text.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/)?.[1];
    go(id ? { view: 'watch', id } : { view: 'search', q: text });
    q.blur();
  };
  search.addEventListener('submit', (e) => (e.preventDefault(), submit()));

  const fromPath = (a) => {
    const [kind, id] = a.path || [];
    if (a.watch) return { view: 'watch', id: a.watch };
    if (kind === 'watch' && id) return { view: 'watch', id };
    if (kind === 'channel' && id) return { view: 'channel', id };
    if (kind === 'search' && id) return { view: 'search', q: id };
    if (a.q) return { view: 'search', q: a.q };
    return { view: 'home' };
  };
  go(fromPath(args));
  return {
    navigate: (a) => go(fromPath(a)),
    back: () => at > 0 && go(history[--at], false),
    forward: () => at < history.length - 1 && go(history[++at], false),
    destroy: () => (busy?.abort(), player?.destroy()),
  };
}
