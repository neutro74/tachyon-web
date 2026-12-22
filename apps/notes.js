// Notes: Markdown notes that sync to your account, with Tachyon AI to tidy, summarize or continue.

import { el, icon, ICONS, contextMenu } from '../ui.js';
import { ago, debounce, md, setMd, spinner } from './common.js';

const AI = [
  ['Rewrite clearly', 'Rewrite this note so it reads clearly. Keep every fact.'],
  ['Fix spelling & grammar', 'Fix the spelling and grammar. Change nothing else.'],
  ['Summarize', 'Summarize this note as a short bullet list.'],
  ['Make study questions', 'Write 8 study questions (with answers) from this note.'],
  ['Continue writing', 'Continue this note naturally from where it stops. Return only the new text.'],
];

export async function mount(view, ctx, args) {
  const { api, toast } = ctx;
  let store = (await api.load('notes')) || { notes: [] };
  if (!Array.isArray(store.notes)) store.notes = [];
  let note = null;
  let filter = '';
  const persist = debounce(() => api.save('notes', store), 500);

  const list = el('div', { class: 'notes-list stagger' });
  const find = el('input', { placeholder: 'Search notes', spellcheck: 'false' });
  const title = el('input', { class: 'notes-title', placeholder: 'Title' });
  const text = el('textarea', { class: 'notes-text', placeholder: 'Write something… Markdown works.' });
  const preview = el('div', { class: 'notes-preview' });
  const saved = el('span', { class: 'muted small' });
  const suggestion = el('div', { class: 'notes-ai', hidden: true });
  const modeSeg = el('div', { class: 'seg' }, el('button', { class: 'on', onclick: () => setMode('write') }, 'Write'), el('button', { onclick: () => setMode('read') }, 'Read'));
  const root = el(
    'div',
    { class: 'app notes' },
    el('aside', { class: 'notes-side' }, el('div', { class: 'notes-side-top' }, el('label', { class: 'app-search' }, icon(ICONS.search), find), el('button', { class: 'icon', title: 'New note', onclick: () => create() }, icon(ICONS.plus))), list),
    el(
      'section',
      { class: 'notes-main' },
      el('div', { class: 'notes-bar' }, modeSeg, saved, el('span', { class: 'spacer' }), el('button', { class: 'chip yt-ai', onclick: (e) => aiMenu(e) }, icon(ICONS.sparkle), 'AI')),
      el('div', { class: 'notes-page' }, title, text, preview, suggestion),
    ),
  );
  view.append(root);

  function renderList() {
    const q = filter.toLowerCase();
    const shown = store.notes.filter((n) => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)).sort((a, b) => b.updated - a.updated);
    list.replaceChildren(
      ...shown.map((n, i) =>
        el(
          'button',
          { class: `notes-item ${n === note ? 'on' : ''}`, style: `--i:${i}`, onclick: () => open(n), oncontextmenu: (e) => (e.preventDefault(), contextMenu(e, [{ label: 'Delete', action: () => remove(n) }])) },
          el('span', { class: 'notes-item-title' }, n.title || 'Untitled'),
          el('span', { class: 'notes-item-sub' }, `${ago(n.updated)} · ${n.body.replace(/\s+/g, ' ').slice(0, 60) || 'Empty'}`),
        ),
      ),
    );
    if (!shown.length) list.append(el('div', { class: 'muted small notes-none' }, filter ? 'No matching notes' : 'No notes yet'));
  }
  function open(n) {
    note = n;
    title.value = n.title;
    text.value = n.body;
    suggestion.hidden = true;
    ctx.setTitle(`${n.title || 'Untitled'} · Notes`);
    if (root.dataset.mode === 'read') setMd(preview, n.body);
    saved.textContent = `Edited ${ago(n.updated)}`;
    renderList();
    root.querySelector('.notes-page').classList.remove('swap-in');
    void root.offsetWidth;
    root.querySelector('.notes-page').classList.add('swap-in');
  }
  function create(body = '', name = '') {
    const n = { id: Math.random().toString(36).slice(2, 10), title: name, body, updated: Date.now() };
    store.notes.unshift(n);
    persist();
    open(n);
    (name ? text : title).focus();
  }
  function remove(n) {
    store.notes = store.notes.filter((x) => x !== n);
    persist();
    if (note === n) store.notes[0] ? open(store.notes[0]) : create();
    else renderList();
    toast('Note deleted');
  }
  const changed = () => {
    if (!note) return;
    note.title = title.value;
    note.body = text.value;
    note.updated = Date.now();
    saved.textContent = 'Saved';
    ctx.setTitle(`${note.title || 'Untitled'} · Notes`);
    persist();
    renderListSoon();
  };
  const renderListSoon = debounce(renderList, 400);
  title.addEventListener('input', changed);
  text.addEventListener('input', changed);
  title.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), text.focus()));
  find.addEventListener('input', () => ((filter = find.value), renderList()));

  function setMode(m) {
    root.dataset.mode = m;
    for (const [i, b] of [...modeSeg.children].entries()) b.classList.toggle('on', (i === 0) === (m === 'write'));
    const on = modeSeg.querySelector('.on');
    modeSeg.style.cssText = `--ind-x:${on.offsetLeft}px;--ind-y:${on.offsetTop}px;--ind-w:${on.offsetWidth}px;--ind-h:${on.offsetHeight}px;--ind-o:1`;
    if (m === 'read') preview.replaceChildren(md(note?.body || '', (u) => ctx.open(u)));
  }

  let busy = null;
  function aiMenu(e) {
    if (!api.signedIn) return toast('Sign in to use Tachyon AI');
    contextMenu(e, AI.map(([label, ask]) => ({ label, action: () => runAi(label, ask) })));
  }
  async function runAi(label, ask) {
    if (!note || busy || !note.body.trim()) return toast(note?.body.trim() ? 'Already working on it' : 'Write something first');
    busy = new AbortController();
    const box = md('');
    const actions = el('div', { class: 'notes-ai-actions' });
    suggestion.hidden = false;
    suggestion.replaceChildren(el('div', { class: 'notes-ai-head' }, icon(ICONS.sparkle), label), box, actions);
    box.replaceChildren(spinner());
    try {
      const result = await api.stream('notes', [{ role: 'user', content: `${ask}\n\n${note.title ? `# ${note.title}\n\n` : ''}${note.body}` }], { signal: busy.signal, onText: (t) => setMd(box, t) });
      const keep = label === 'Continue writing' ? `${note.body.replace(/\s*$/, '')}\n\n${result.trim()}` : null;
      actions.append(
        label === 'Summarize' || label === 'Make study questions'
          ? el('button', { class: 'button primary', onclick: () => ((note.body = `${note.body.replace(/\s*$/, '')}\n\n## ${label === 'Summarize' ? 'Summary' : 'Study questions'}\n\n${result.trim()}`), apply()) }, 'Add to note')
          : el('button', { class: 'button primary', onclick: () => ((note.body = keep ?? result.trim()), apply()) }, label === 'Continue writing' ? 'Add to note' : 'Replace note'),
        el('button', { class: 'button', onclick: () => create(result.trim(), `${note.title || 'Untitled'} (${label.toLowerCase()})`) }, 'Save as new note'),
        el('button', { class: 'button', onclick: () => (suggestion.hidden = true) }, 'Dismiss'),
      );
    } catch (err) {
      if (err.name !== 'AbortError') setMd(box, `*${err.message}*`);
    }
    busy = null;
  }
  function apply() {
    note.updated = Date.now();
    text.value = note.body;
    if (root.dataset.mode === 'read') setMd(preview, note.body);
    suggestion.hidden = true;
    persist();
    renderList();
    toast('Note updated');
  }

  root.dataset.mode = 'write';
  if (args.text) create(args.text, args.title || '');
  else if (store.notes.length) open([...store.notes].sort((a, b) => b.updated - a.updated)[0]);
  else create();
  requestAnimationFrame(() => setMode('write'));
  return {
    destroy: () => busy?.abort(),
    navigate: (a) => a.text && create(a.text, a.title || ''),
  };
}
