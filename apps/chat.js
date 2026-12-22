// Chat: public rooms and direct messages, live. "@ai" in a message gets an answer from Tachyon AI.

import { el, icon, ICONS, contextMenu, dialog } from '../ui.js';
import { avatar, clock, empty, md, spinner, swap } from './common.js';

export async function mount(view, ctx, args) {
  const { api, toast } = ctx;
  const root = el('div', { class: 'app chat' });
  view.append(root);
  if (!api.ready || !api.signedIn) {
    root.append(empty('Sign in to chat', api.ready ? 'Talk with friends in rooms or direct messages.' : 'Add an app server in Settings → Connection first.', ...(api.ready ? [el('button', { class: 'button primary', onclick: ctx.signIn }, 'Sign in')] : [])));
    const off = api.onChange(() => api.signedIn && (off(), ctx.openApp('chat', args, { here: true })));
    return { destroy: off };
  }

  const people = new Map(); // username → profile
  let rooms = [];
  let online = new Set();
  let room = null;
  let messages = [];
  const typing = new Map(); // username → timeout
  let replyTo = null;

  const roomList = el('div', { class: 'chat-rooms' });
  const onlineList = el('div', { class: 'chat-online' });
  const title = el('div', { class: 'chat-title' });
  const list = el('div', { class: 'chat-list' });
  const scroller = el('div', { class: 'chat-scroll' }, list);
  const typingLine = el('div', { class: 'chat-typing' });
  const replyBar = el('div', { class: 'chat-reply', hidden: true });
  const input = el('textarea', { class: 'chat-input', rows: '1', placeholder: 'Message', spellcheck: 'true' });
  const mode = el('span', { class: 'chat-mode' });
  root.append(
    el(
      'aside',
      { class: 'chat-side' },
      el('div', { class: 'chat-side-head' }, el('span', {}, 'Chats'), el('button', { class: 'icon', title: 'New direct message', onclick: newDm }, icon(ICONS.plus))),
      roomList,
      el('div', { class: 'chat-side-head small' }, 'Online'),
      onlineList,
      mode,
    ),
    el('section', { class: 'chat-main' }, title, scroller, el('div', { class: 'chat-composer' }, typingLine, replyBar, el('div', { class: 'chat-box' }, input, el('button', { class: 'ai-send', title: 'Send', onclick: () => send() }, icon(ICONS.arrow))))),
  );

  async function profile(name) {
    if (!name || people.has(name)) return people.get(name);
    people.set(name, { username: name, name });
    try {
      const r = await api.get(`/api/users/${encodeURIComponent(name)}`);
      people.set(name, r.profile);
      paintMessages();
    } catch {}
    return people.get(name);
  }

  function renderRooms() {
    roomList.replaceChildren(
      ...rooms.map((r) =>
        el(
          'button',
          { class: `chat-room ${room?.id === r.id ? 'on' : ''}`, onclick: () => openRoom(r) },
          r.kind === 'dm' ? avatar(people.get(r.name) || { username: r.name }, 24) : el('span', { class: 'chat-hash' }, '#'),
          el('span', { class: 'chat-room-name' }, r.name),
          r.unread && room?.id !== r.id ? el('span', { class: 'chat-unread' }, String(r.unread)) : '',
        ),
      ),
    );
    for (const r of rooms) if (r.kind === 'dm') profile(r.name);
  }
  function renderOnline() {
    onlineList.replaceChildren(...[...online].map((n) => el('button', { class: 'chat-person', onclick: () => n !== api.me.username && dmWith(n) }, avatar(people.get(n) || { username: n }, 22), el('span', {}, people.get(n)?.name || n))));
  }

  async function loadRooms() {
    const r = await api.get('/api/chat/rooms');
    rooms = r.rooms;
    online = new Set(r.online);
    for (const n of online) profile(n);
    renderRooms();
    renderOnline();
  }

  async function openRoom(r) {
    room = r;
    r.unread = 0;
    replyTo = null;
    paintReply();
    renderRooms();
    ctx.setTitle(r.kind === 'dm' ? r.name : `#${r.name}`);
    ctx.setPath(`${r.id}`);
    title.replaceChildren(r.kind === 'dm' ? avatar(people.get(r.name) || { username: r.name }, 28) : el('span', { class: 'chat-hash big' }, '#'), el('div', {}, el('div', { class: 'chat-room-title' }, r.name), r.topic ? el('div', { class: 'muted small' }, r.topic) : ''));
    swap(list, el('div', { class: 'chat-wait' }, spinner()));
    try {
      const h = await api.get(`/api/chat/rooms/${r.id}/messages`);
      if (room !== r) return;
      for (const [n, p] of Object.entries(h.users || {})) if (p) people.set(n, p);
      messages = h.messages;
      paintMessages(true);
    } catch (e) {
      swap(list, empty('Could not load messages', e.message));
    }
    input.focus();
  }

  function paintMessages(scroll = false) {
    if (!room) return;
    const stick = scroll || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
    if (!messages.length) {
      list.replaceChildren(empty(room.kind === 'dm' ? `This is the start of your conversation with ${room.name}` : `Welcome to #${room.name}`, 'Say hi. Mention @ai to ask Tachyon AI.'));
      return;
    }
    const kids = [];
    let prev = null;
    for (const m of messages) {
      const who = m.bot || m.user;
      const grouped = prev && (prev.bot || prev.user) === who && m.created - prev.created < 5 * 60000 && !m.reply;
      kids.push(message(m, grouped));
      prev = m;
    }
    const known = new Set([...list.querySelectorAll('[data-id]')].map((n) => n.dataset.id));
    list.replaceChildren(...kids);
    for (const k of kids) if (!known.has(k.dataset.id) && !scroll) k.classList.add('fresh');
    if (stick) scroller.scrollTop = scroller.scrollHeight;
  }

  function message(m, grouped) {
    const mine = m.user === api.me.username;
    const p = m.bot ? { name: m.bot, username: 'ai' } : people.get(m.user) || { username: m.user, name: m.user };
    const replied = m.reply ? messages.find((x) => x.id === m.reply) : null;
    const box = el(
      'div',
      { class: `chat-msg ${grouped ? 'grouped' : ''} ${m.bot ? 'bot' : ''}`, 'data-id': String(m.id), oncontextmenu: (e) => menu(e, m, mine) },
      grouped ? el('span', { class: 'chat-time-side' }, clock(m.created)) : m.bot ? el('span', { class: 'avatar ai-avatar', style: '--s:36px' }, icon(ICONS.sparkle)) : avatar(p, 36),
      el(
        'div',
        { class: 'chat-content' },
        replied ? el('div', { class: 'chat-replied' }, `↪ ${replied.bot || replied.user}: ${replied.body.slice(0, 80)}`) : '',
        grouped ? '' : el('div', { class: 'chat-head' }, el('span', { class: 'chat-name', style: p.accent ? `color:color-mix(in oklab, ${p.accent} 60%, var(--ink))` : '' }, p.name || p.username), m.bot ? el('span', { class: 'badge' }, 'AI') : '', el('span', { class: 'chat-time' }, clock(m.created))),
        m.bot ? md(m.body, (u) => ctx.open(u)) : el('div', { class: 'chat-body' }, m.body),
        m.edited ? el('span', { class: 'chat-edited' }, '(edited)') : '',
      ),
      el('div', { class: 'chat-actions' }, el('button', { title: 'Reply', onclick: () => reply(m) }, '↪'), mine ? el('button', { title: 'Edit', onclick: () => edit(m) }, icon(ICONS.edit)) : ''),
    );
    return box;
  }

  function menu(e, m, mine) {
    e.preventDefault();
    contextMenu(e, [
      { label: 'Reply', action: () => reply(m) },
      { label: 'Copy text', action: () => navigator.clipboard.writeText(m.body).then(() => toast('Copied')) },
      ...(m.user && !mine ? [{ label: `Message ${m.user}`, action: () => dmWith(m.user) }] : []),
      ...(mine ? ['-', { label: 'Edit', action: () => edit(m) }, { label: 'Delete', action: () => api.post(`/api/chat/messages/${m.id}/delete`).catch((err) => toast(err.message)) }] : []),
    ]);
  }
  function reply(m) {
    replyTo = m;
    paintReply();
    input.focus();
  }
  function paintReply() {
    replyBar.hidden = !replyTo;
    if (replyTo) replyBar.replaceChildren(el('span', {}, `Replying to ${replyTo.bot || replyTo.user}`), el('button', { onclick: () => ((replyTo = null), paintReply()) }, icon(ICONS.close)));
  }
  function edit(m) {
    dialog((close) => {
      const t = el('textarea', { class: 'field', rows: '4' });
      t.value = m.body;
      const form = el('form', { class: 'form' }, el('h3', {}, 'Edit message'), t, el('div', { class: 'actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'button', onclick: close }, 'Cancel'), el('button', { class: 'button primary' }, 'Save')));
      form.onsubmit = (e) => {
        e.preventDefault();
        api.post(`/api/chat/messages/${m.id}/edit`, { body: t.value }).then(close, (err) => toast(err.message));
      };
      setTimeout(() => t.focus(), 60);
      return form;
    });
  }

  async function send() {
    const body = input.value.trim();
    if (!body || !room) return;
    input.value = '';
    autosize();
    const reply = replyTo?.id;
    replyTo = null;
    paintReply();
    if (live.send({ t: 'send', room: room.id, body, reply })) return;
    try {
      await api.post(`/api/chat/rooms/${room.id}/messages`, { body, reply });
    } catch (e) {
      toast(e.message);
      input.value = body;
    }
  }

  async function dmWith(name) {
    try {
      const r = await api.post(`/api/chat/dm/${encodeURIComponent(name)}`);
      await loadRooms();
      openRoom(rooms.find((x) => x.id === r.room.id) || { ...r.room });
    } catch (e) {
      toast(e.message);
    }
  }
  function newDm() {
    dialog((close) => {
      const name = el('input', { placeholder: 'Username', spellcheck: 'false' });
      const form = el('form', { class: 'form' }, el('h3', {}, 'New message'), el('label', {}, el('span', {}, 'To'), name), el('div', { class: 'actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'button', onclick: close }, 'Cancel'), el('button', { class: 'button primary' }, 'Start')));
      form.onsubmit = (e) => {
        e.preventDefault();
        close();
        dmWith(name.value.trim().replace(/^@/, ''));
      };
      setTimeout(() => name.focus(), 60);
      return form;
    });
  }

  function paintTyping() {
    const names = [...typing.keys()].filter((n) => n !== api.me.username);
    typingLine.textContent = names.length ? `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} typing…` : '';
    typingLine.classList.toggle('on', !!names.length);
  }

  const live = api.live((e) => {
    if (e.t === 'hello') {
      online = new Set(e.online);
      renderOnline();
    } else if (e.t === 'msg') {
      const m = e.message;
      if (room && m.room === room.id) {
        if (!messages.some((x) => x.id === m.id)) messages.push(m);
        typing.delete(m.bot || m.user);
        paintTyping();
        if (m.user) profile(m.user);
        paintMessages();
        if (ctx.active && document.visibilityState === 'visible') api.post(`/api/chat/rooms/${room.id}/read`, { id: m.id }).catch(() => {});
      } else {
        const r = rooms.find((x) => x.id === m.room);
        if (r) {
          r.unread = (r.unread || 0) + 1;
          renderRooms();
        } else loadRooms();
        if (m.user !== api.me.username) toast(`${m.bot || m.user}: ${m.body.slice(0, 60)}`);
      }
    } else if (e.t === 'edit' || e.t === 'delete') {
      const i = messages.findIndex((x) => x.id === (e.message?.id ?? e.id));
      if (i >= 0) {
        if (e.t === 'edit') messages[i] = e.message;
        else messages.splice(i, 1);
        paintMessages();
      }
    } else if (e.t === 'typing' && room && e.room === room.id) {
      clearTimeout(typing.get(e.user));
      typing.set(e.user, setTimeout(() => (typing.delete(e.user), paintTyping()), 4000));
      paintTyping();
    } else if (e.t === 'presence') {
      if (e.online) online.add(e.user);
      else online.delete(e.user);
      profile(e.user);
      renderOnline();
    } else if (e.t === 'rooms') loadRooms();
    else if (e.t === 'profile') {
      people.set(e.profile.username, e.profile);
      paintMessages();
      renderOnline();
    }
    mode.textContent = live.mode === 'https' ? 'Live over HTTPS' : 'Live';
  });

  let lastTyping = 0;
  const autosize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
  };
  input.addEventListener('input', () => {
    autosize();
    if (room && Date.now() - lastTyping > 2500) {
      lastTyping = Date.now();
      if (!live.send({ t: 'typing', room: room.id })) api.post(`/api/chat/rooms/${room.id}/typing`).catch(() => {});
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  try {
    await loadRooms();
    const want = Number(args.path?.[0]) || null;
    openRoom(rooms.find((r) => r.id === want) || rooms.find((r) => r.name === 'general') || rooms[0]);
  } catch (e) {
    list.replaceChildren(empty('Could not load chat', e.message));
  }
  return {
    destroy: () => live.close(),
    navigate: (a) => {
      const r = rooms.find((x) => x.id === Number(a.path?.[0]));
      if (r) openRoom(r);
    },
  };
}
