// Code: run JavaScript (in a sandboxed frame) or Python (Pyodide, loaded through Tachyon), with
// Tachyon AI to fix or explain it.

import { el, icon, ICONS } from '../ui.js';
import { codeFrom, debounce, md, setMd, spinner } from './common.js';
import { editor } from './editor.js';

const SAMPLES = {
  js: `// JavaScript runs in a sandbox. Ctrl+Enter runs it.
const fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2));
for (let i = 0; i < 10; i++) console.log(i, fib(i));
console.log({ hello: 'Tachyon', time: new Date().toLocaleTimeString() });
`,
  py: `# Python runs in your browser (Pyodide). Ctrl+Enter runs it.
import math, statistics

nums = [math.sqrt(i) for i in range(1, 11)]
print("roots:", [round(n, 3) for n in nums])
print("mean:", statistics.mean(nums))
`,
};

const RUNNER = (id) => `<!doctype html><script>
const fmt = (v) => { try { if (typeof v === 'string') return v; if (v instanceof Error) return v.stack || String(v); return JSON.stringify(v, (k, x) => typeof x === 'bigint' ? x + 'n' : typeof x === 'function' ? '[function ' + (x.name || 'anonymous') + ']' : x, 2) ?? String(v); } catch { return String(v); } };
const send = (k, a) => parent.postMessage({ run: ${id}, k, s: [...a].map(fmt).join(' ') }, '*');
for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = (...a) => send(k === 'error' ? 'err' : k === 'warn' ? 'warn' : 'out', a);
addEventListener('error', (e) => send('err', [e.error?.stack || e.message]));
addEventListener('unhandledrejection', (e) => send('err', ['Uncaught (in promise) ' + fmt(e.reason)]));
<\/script>`;

export async function mount(view, ctx) {
  const { api, toast } = ctx;
  const saved = (await api.load('code')) || {};
  let lang = saved.lang || 'js';
  const code = { js: saved.js ?? SAMPLES.js, py: saved.py ?? SAMPLES.py };
  const persist = debounce(() => api.save('code', { lang, ...code }), 600);

  const out = el('div', { class: 'code-out' });
  const status = el('span', { class: 'code-status muted' });
  const explain = el('div', { class: 'code-explain', hidden: true });
  const ed = editor({ value: code[lang], onChange: (v) => ((code[lang] = v), persist()), onRun: run });
  const runBtn = el('button', { class: 'button primary code-run', onclick: run }, icon('<path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/>'), 'Run');
  const seg = el('div', { class: 'seg' }, el('button', { 'data-l': 'js', onclick: () => setLang('js') }, 'JavaScript'), el('button', { 'data-l': 'py', onclick: () => setLang('py') }, 'Python'));
  const root = el(
    'div',
    { class: 'app code' },
    el(
      'div',
      { class: 'app-top' },
      el('h1', {}, 'Code'),
      seg,
      el('span', { class: 'spacer' }),
      el('button', { class: 'chip yt-ai', onclick: () => ai('fix') }, icon(ICONS.sparkle), 'Fix'),
      el('button', { class: 'chip yt-ai', onclick: () => ai('explain') }, icon(ICONS.sparkle), 'Explain'),
      runBtn,
    ),
    el('div', { class: 'code-split' }, el('div', { class: 'code-ed' }, ed.el), el('div', { class: 'code-right' }, el('div', { class: 'code-out-head' }, el('span', {}, 'Output'), status, el('button', { class: 'chip', onclick: () => out.replaceChildren() }, 'Clear')), out, explain)),
  );
  view.append(root);
  ctx.setTitle('Code');

  function setLang(l) {
    lang = l;
    ed.value = code[l];
    for (const b of seg.children) b.classList.toggle('on', b.dataset.l === l);
    const on = seg.querySelector('.on');
    seg.style.cssText = `--ind-x:${on.offsetLeft}px;--ind-y:${on.offsetTop}px;--ind-w:${on.offsetWidth}px;--ind-h:${on.offsetHeight}px;--ind-o:1`;
    persist();
  }

  const lines = [];
  const print = (kind, s) => {
    const line = el('div', { class: `code-line ${kind}` }, s);
    out.append(line);
    lines.push(`${kind === 'err' ? 'Error: ' : ''}${s}`);
    out.scrollTop = out.scrollHeight;
  };

  // JavaScript
  let jsFrame = null;
  let runId = 0;
  const onMessage = (e) => {
    if (e.source !== jsFrame?.contentWindow || e.data?.run !== runId) return;
    print(e.data.k, e.data.s);
  };
  addEventListener('message', onMessage);
  function runJs() {
    jsFrame?.remove();
    runId += 1;
    jsFrame = el('iframe', { sandbox: 'allow-scripts allow-modals', class: 'code-sandbox' });
    jsFrame.srcdoc = `${RUNNER(runId)}<script>${code.js.replace(/<\/script/gi, '<\\/script')}\n<\/script>`;
    root.append(jsFrame);
    status.textContent = '';
  }

  // Python
  let worker = null;
  let pyBusy = false;
  function pyWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('./py-worker.js', import.meta.url));
    worker.onmessage = async (e) => {
      const m = e.data;
      if (m.type === 'fetch') {
        try {
          if (!ctx.proxy) throw new Error('Not connected to a relay');
          const r = await ctx.proxy.fetch(m.url);
          const body = await r.arrayBuffer();
          worker.postMessage({ type: 'fetched', id: m.id, status: r.status, type_: r.headers.get('content-type'), body }, [body]);
        } catch (err) {
          worker.postMessage({ type: 'fetched', id: m.id, error: err.message });
        }
      } else if (m.type === 'out' || m.type === 'err') print(m.type, m.s);
      else if (m.type === 'status') status.replaceChildren(spinner(), m.s);
      else if (m.type === 'done') {
        pyBusy = false;
        status.textContent = m.failed ? 'Failed' : 'Done';
        runBtn.disabled = false;
      }
    };
    return worker;
  }
  function runPy() {
    if (pyBusy) return;
    pyBusy = true;
    runBtn.disabled = true;
    status.replaceChildren(spinner(), 'Running…');
    pyWorker().postMessage({ type: 'run', code: code.py });
  }

  function run() {
    out.replaceChildren();
    lines.length = 0;
    explain.hidden = true;
    if (lang === 'js') runJs();
    else runPy();
  }

  let busy = null;
  async function ai(kind) {
    if (!api.signedIn) return toast('Sign in to use Tachyon AI');
    if (busy) return;
    busy = new AbortController();
    const language = lang === 'js' ? 'JavaScript' : 'Python';
    const errors = lines.filter((l) => l.startsWith('Error: ')).join('\n');
    const ask = kind === 'fix' ? `Fix this ${language} code.${errors ? `\nIt fails with:\n${errors.slice(0, 3000)}` : ''}\n\`\`\`\n${code[lang]}\n\`\`\`` : `Explain this ${language} code.\n\`\`\`\n${code[lang]}\n\`\`\``;
    explain.hidden = false;
    const box = md('');
    explain.replaceChildren(el('div', { class: 'code-explain-head' }, icon(ICONS.sparkle), kind === 'fix' ? 'Fixing…' : 'Explanation'), box);
    box.replaceChildren(spinner());
    try {
      const text = await api.stream('code', [{ role: 'user', content: ask }], { signal: busy.signal, onText: (t) => setMd(box, t) });
      if (kind === 'fix') {
        const fixed = codeFrom(text);
        explain.firstChild.replaceChildren(icon(ICONS.sparkle), 'Suggested fix', el('button', { class: 'chip', onclick: () => ((ed.value = fixed), (code[lang] = fixed), persist(), toast('Fix applied'), run()) }, 'Apply and run'));
      }
    } catch (e) {
      if (e.name !== 'AbortError') setMd(box, `*${e.message}*`);
    }
    busy = null;
  }

  requestAnimationFrame(() => setLang(lang));
  return {
    destroy: () => {
      removeEventListener('message', onMessage);
      worker?.terminate();
      busy?.abort();
    },
  };
}
