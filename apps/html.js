// HTML Studio: write a page and see it live, or have Tachyon AI write or change it.

import { el, icon, ICONS, contextMenu, dialog } from '../ui.js';
import { codeFrom, debounce, spinner } from './common.js';
import { editor } from './editor.js';

const STARTER = `<!doctype html>
<html>
<head>
  <style>
    body { font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #0d0c12; color: #f2f0ea; }
    h1 { font-weight: 600; }
  </style>
</head>
<body>
  <h1>Hello from HTML Studio</h1>
  <script>
    document.querySelector('h1').onclick = (e) => (e.target.textContent = 'You clicked!');
  </script>
</body>
</html>
`;

export async function mount(view, ctx) {
  const { api, toast } = ctx;
  let store = (await api.load('html')) || { projects: [] };
  if (!store.projects.length) store.projects.push({ id: 'p' + Date.now().toString(36), name: 'My page', code: STARTER, updated: Date.now() });
  let project = store.projects[0];
  const persist = debounce(() => api.save('html', store), 500);

  const preview = el('iframe', { class: 'html-preview', sandbox: 'allow-scripts allow-modals allow-forms allow-popups', title: 'Preview' });
  const ed = editor({
    value: project.code,
    placeholder: 'Write HTML here',
    onChange: (v) => {
      project.code = v;
      project.updated = Date.now();
      persist();
      render();
    },
    onRun: () => render.now(),
  });
  const render = Object.assign(debounce(() => (preview.srcdoc = ed.value), 350), { now: () => (preview.srcdoc = ed.value) });
  const name = el('button', { class: 'html-name', title: 'Projects' });
  const prompt = el('input', { class: 'html-ai-input', placeholder: 'Describe a page, or a change, and press Enter' });
  const aiBox = el('form', { class: 'html-ai' }, icon(ICONS.sparkle), prompt);
  const root = el(
    'div',
    { class: 'app html-studio' },
    el(
      'div',
      { class: 'app-top' },
      name,
      aiBox,
      el('div', { class: 'seg html-layout' }, ...['Split', 'Code', 'Preview'].map((n, i) => el('button', { class: i === 0 ? 'on' : '', onclick: (e) => layout(n.toLowerCase(), e.currentTarget) }, n))),
      el('button', { class: 'icon', title: 'Run (Ctrl+Enter)', onclick: () => render.now() }, icon(ICONS.reload)),
      el('button', { class: 'icon', title: 'More', onclick: (e) => more(e) }, icon('<circle cx="3.5" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.5" cy="8" r="1"/>')),
    ),
    el('div', { class: 'html-split' }, el('div', { class: 'html-code' }, ed.el), el('div', { class: 'html-view' }, preview)),
  );
  view.append(root);

  function paintName() {
    name.replaceChildren(el('span', {}, project.name), icon('<path d="m4.5 6.5 3.5 3.5 3.5-3.5"/>'));
    ctx.setTitle(`${project.name} · HTML`);
  }
  function openProject(p) {
    project = p;
    ed.value = p.code;
    paintName();
    render.now();
  }
  name.onclick = (e) => {
    const r = name.getBoundingClientRect();
    contextMenu({ clientX: r.left, clientY: r.bottom + 6 }, [
      ...store.projects.map((p) => ({ label: `${p === project ? '✓ ' : ''}${p.name}`, action: () => openProject(p) })),
      '-',
      {
        label: 'New page',
        action: () => {
          const p = { id: 'p' + Date.now().toString(36), name: `Page ${store.projects.length + 1}`, code: STARTER, updated: Date.now() };
          store.projects.unshift(p);
          persist();
          openProject(p);
        },
      },
      { label: 'Rename', action: rename },
      { label: 'Delete', disabled: store.projects.length < 2, action: () => ((store.projects = store.projects.filter((p) => p !== project)), persist(), openProject(store.projects[0])) },
    ]);
  };
  function rename() {
    dialog((close) => {
      const input = el('input', { value: project.name });
      const form = el('form', { class: 'form' }, el('h3', {}, 'Rename'), input, el('div', { class: 'actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'button', onclick: close }, 'Cancel'), el('button', { class: 'button primary' }, 'Save')));
      form.onsubmit = (e) => {
        e.preventDefault();
        project.name = input.value.trim() || project.name;
        persist();
        paintName();
        close();
      };
      setTimeout(() => input.select(), 60);
      return form;
    });
  }
  function more(e) {
    contextMenu(e, [
      { label: 'Open in a new browser tab', action: () => window.open(URL.createObjectURL(new Blob([ed.value], { type: 'text/html' })), '_blank') },
      { label: 'Download .html', action: () => Object.assign(el('a', { href: URL.createObjectURL(new Blob([ed.value], { type: 'text/html' })), download: `${project.name.replace(/[^\w-]+/g, '-')}.html` })).click() },
      { label: 'Copy code', action: () => navigator.clipboard.writeText(ed.value).then(() => toast('Copied')) },
      '-',
      { label: 'Rename', action: rename },
    ]);
  }
  function layout(mode, btn) {
    root.dataset.layout = mode;
    const seg = btn.parentElement;
    for (const b of seg.children) b.classList.toggle('on', b === btn);
    slide(seg);
  }
  const slide = (seg) => {
    const on = seg.querySelector('.on');
    seg.style.cssText += `;--ind-x:${on.offsetLeft}px;--ind-y:${on.offsetTop}px;--ind-w:${on.offsetWidth}px;--ind-h:${on.offsetHeight}px;--ind-o:1`;
  };

  let busy = null;
  aiBox.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ask = prompt.value.trim();
    if (!ask || busy) return;
    if (!api.signedIn) return toast('Sign in to use Tachyon AI');
    busy = new AbortController();
    aiBox.classList.add('busy');
    aiBox.firstChild.replaceWith(spinner());
    const changing = ed.value.trim() && ed.value !== STARTER;
    const before = ed.value;
    try {
      const text = await api.stream('html', [{ role: 'user', content: changing ? `Here is my page:\n\`\`\`html\n${before}\n\`\`\`\nChange it: ${ask}` : ask }], {
        signal: busy.signal,
        onText: (t) => {
          const partial = t.match(/```html\s*\n([\s\S]*)/i)?.[1]?.replace(/```\s*$/, '');
          if (partial) ed.value = partial;
        },
      });
      ed.value = codeFrom(text, 'html');
      project.code = ed.value;
      persist();
      render.now();
      prompt.value = '';
      toast(changing ? 'Page updated' : 'Page written');
    } catch (err) {
      if (err.name !== 'AbortError') toast(err.message);
      ed.value = before;
    }
    aiBox.classList.remove('busy');
    aiBox.querySelector('.spinner')?.replaceWith(icon(ICONS.sparkle));
    busy = null;
  });

  paintName();
  render.now();
  requestAnimationFrame(() => slide(root.querySelector('.html-layout')));
  return { destroy: () => busy?.abort() };
}
