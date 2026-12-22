// Tachyon AI: conversations that stream in, saved to your account.

import { el, icon, ICONS } from '../ui.js';
import { empty, md, setMd, swap, spinner } from './common.js';

const SUGGESTIONS = ['Explain how a tachyon would behave', 'Write a study plan for a chemistry test', 'Give me 5 fun facts about octopuses', 'Help me write an email asking for an extension'];

export async function mount(view, ctx, args) {
  const { api, toast } = ctx;
  const root = el('div', { class: 'app ai' });
  view.append(root);
  if (!api.ready || !api.signedIn) {
    root.append(empty('Sign in to use Tachyon AI', api.ready ? 'AI is part of your Tachyon account.' : 'Add an app server in Settings → Connection first.', ...(api.ready ? [el('button', { class: 'button primary', onclick: ctx.signIn }, 'Sign in')] : [])));
    const off = api.onChange(() => api.signedIn && (off(), ctx.openApp('ai', args, { here: true })));
    return { destroy: off, navigate: () => {} };
  }

  const status = await api.aiStatus();
  let store = (await api.load('ai')) || { chats: [] };
  let chat = null;
  let busy = null;

  const list = el('div', { class: 'ai-list' });
  const thread = el('div', { class: 'ai-thread' });
  const scroller = el('div', { class: 'ai-scroll' }, thread);
  const input = el('textarea', { class: 'ai-input', rows: '1', placeholder: 'Ask anything', spellcheck: 'true' });
  const sendBtn = el('button', { class: 'ai-send', title: 'Send (Enter)' }, icon(ICONS.arrow));
  const model = el('span', { class: 'badge' }, status.available ? status.model : 'AI is offline');
  root.append(
    el(
      'aside',
      { class: 'ai-side' },
      el('button', { class: 'button ai-new', onclick: () => open(null) }, icon(ICONS.plus), 'New chat'),
      list,
    ),
    el(
      'section',
      { class: 'ai-main' },
      scroller,
      el('div', { class: 'ai-composer' }, el('div', { class: 'ai-box' }, input, sendBtn), el('div', { class: 'ai-foot' }, model, el('span', { class: 'muted' }, 'Tachyon AI can make mistakes. Check what matters.'))),
    ),
  );

  const persist = () => {
    store.chats = store.chats.slice(0, 60);
    api.save('ai', store);
  };
  const renderList = () => {
    list.replaceChildren(
      ...store.chats.map((c) =>
        el(
          'div',
          { class: `ai-item ${c === chat ? 'on' : ''}`, onclick: () => open(c) },
          el('span', { class: 'ai-item-title' }, c.title || 'New chat'),
          el(
            'button',
            {
              class: 'ai-item-x',
              title: 'Delete',
              onclick: (e) => {
                e.stopPropagation();
                store.chats = store.chats.filter((x) => x !== c);
                persist();
                if (chat === c) open(null);
                else renderList();
              },
            },
            icon(ICONS.close),
          ),
        ),
      ),
    );
  };

  function bubble(m, i) {
    const box = el('div', { class: `ai-msg ${m.role}`, style: `--i:${i}` });
    if (m.role === 'user') box.append(el('div', { class: 'ai-user' }, m.content));
    else {
      const body = md(m.content, (u) => ctx.open(u));
      const tools = el(
        'div',
        { class: 'ai-tools' },
        el('button', { title: 'Copy', onclick: () => navigator.clipboard.writeText(m.content).then(() => toast('Copied')) }, 'Copy'),
        el('button', { title: 'Regenerate', onclick: () => regenerate(m) }, 'Regenerate'),
      );
      box.append(el('div', { class: 'ai-mark' }, icon(ICONS.sparkle)), el('div', { class: 'ai-answer' }, body, tools));
    }
    return box;
  }

  function open(c) {
    busy?.abort();
    chat = c;
    renderList();
    ctx.setTitle(c?.title || 'AI');
    if (!c) {
      swap(
        thread,
        el(
          'div',
          { class: 'ai-welcome' },
          el('div', { class: 'ai-orb' }, icon(ICONS.sparkle)),
          el('h2', {}, `Hi${api.me ? `, ${api.me.name}` : ''}`),
          el('p', { class: 'muted' }, 'What do you want to know?'),
          el('div', { class: 'ai-suggest stagger' }, ...SUGGESTIONS.map((s, i) => el('button', { class: 'chip', style: `--i:${i}`, onclick: () => send(s) }, s))),
        ),
      );
    } else swap(thread, ...c.messages.map(bubble));
    scroller.scrollTop = scroller.scrollHeight;
    input.focus();
  }

  async function run() {
    const answer = { role: 'assistant', content: '' };
    chat.messages.push(answer);
    const box = bubble(answer, 0);
    box.classList.add('streaming');
    const body = box.querySelector('.md');
    body.replaceChildren(spinner());
    thread.append(box);
    scroller.scrollTop = scroller.scrollHeight;
    busy = new AbortController();
    setBusy(true);
    try {
      const msgs = chat.messages.slice(0, -1).map(({ role, content }) => ({ role, content }));
      await api.stream(chat.task || 'chat', msgs, {
        context: chat.context,
        signal: busy.signal,
        onText: (t) => {
          answer.content = t;
          const stick = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
          setMd(body, t);
          if (stick) scroller.scrollTop = scroller.scrollHeight;
        },
      });
    } catch (e) {
      if (e.name !== 'AbortError') {
        answer.content ||= `*${e.message}*`;
        setMd(body, answer.content);
      }
    }
    if (!answer.content) chat.messages.pop(), box.remove();
    box.classList.remove('streaming');
    busy = null;
    setBusy(false);
    chat.updated = Date.now();
    persist();
  }

  function send(text = input.value.trim(), extra = {}) {
    if (!text || busy) return;
    if (!status.available) return toast('Tachyon AI is offline right now');
    if (!chat) {
      chat = { id: Math.random().toString(36).slice(2, 10), title: text.slice(0, 48), messages: [], updated: Date.now(), ...extra };
      store.chats.unshift(chat);
      thread.replaceChildren();
      ctx.setTitle(chat.title);
    }
    chat.messages.push({ role: 'user', content: text });
    thread.append(bubble({ role: 'user', content: text }, 0));
    input.value = '';
    autosize();
    renderList();
    run();
  }
  function regenerate(m) {
    if (busy || !chat) return;
    const i = chat.messages.indexOf(m);
    chat.messages.splice(i);
    swap(thread, ...chat.messages.map(bubble));
    run();
  }
  function setBusy(on) {
    sendBtn.classList.toggle('stop', on);
    sendBtn.replaceChildren(icon(on ? '<rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor"/>' : ICONS.arrow));
    sendBtn.title = on ? 'Stop' : 'Send (Enter)';
  }
  const autosize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
  };
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  sendBtn.onclick = () => (busy ? busy.abort() : send());

  function navigate(a) {
    if (a.ask) {
      open(null);
      send(a.ask, a.task ? { task: a.task, context: a.context } : {});
    } else if (a.chat) open(store.chats.find((c) => c.id === a.chat) || null);
  }

  open(null);
  if (args.ask) navigate(args);
  return { navigate, destroy: () => busy?.abort() };
}
