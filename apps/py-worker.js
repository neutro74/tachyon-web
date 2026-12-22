// Runs Python (Pyodide) for the Code app. Every download goes through the page, which fetches it
// through Tachyon's relay: CDNs that a network blocks still load, and nothing is rewritten.

const BASE = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';
const waiting = new Map();
let next = 0;
const scripts = new Map();

function viaPage(url) {
  return new Promise((resolve, reject) => {
    const id = ++next;
    waiting.set(id, { resolve, reject });
    postMessage({ type: 'fetch', id, url: String(url) });
  });
}
const typeOf = (url, given) => (/\.wasm(\?|$)/.test(url) ? 'application/wasm' : /\.js(\?|$)/.test(url) ? 'text/javascript' : given || 'application/octet-stream');

self.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), BASE).href;
  const r = await viaPage(url);
  if (!(r.status >= 200 && r.status < 300)) postMessage({ type: 'err', s: `Download failed (${r.status}): ${url}` });
  return new Response(r.body, { status: r.status || 502, headers: { 'content-type': typeOf(url, r.type_) } });
};
// importScripts is synchronous, so scripts Pyodide loads that way are fetched beforehand.
const realImport = self.importScripts.bind(self);
self.importScripts = (...urls) => realImport(...urls.map((u) => scripts.get(new URL(u, BASE).href) || u));
async function preload(name) {
  const r = await viaPage(BASE + name);
  if (r.status !== 200) throw new Error(`Could not download ${name} (${r.status})`);
  scripts.set(BASE + name, URL.createObjectURL(new Blob([r.body], { type: 'text/javascript' })));
}

let py = null;
async function boot() {
  await Promise.all([preload('pyodide.js'), preload('pyodide.asm.js')]);
  self.importScripts(BASE + 'pyodide.js');
  py = await self.loadPyodide({ indexURL: BASE, stdout: (s) => postMessage({ type: 'out', s }), stderr: (s) => postMessage({ type: 'err', s }) });
  py.setStdin({ stdin: () => null });
  return py;
}
let booting = null;

addEventListener('unhandledrejection', (e) => {
  postMessage({ type: 'err', s: String(e.reason?.message || e.reason) });
  postMessage({ type: 'done', failed: true });
});

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'fetched') {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w?.reject(new Error(m.error));
    else w?.resolve(m);
    return;
  }
  if (m.type === 'run') {
    try {
      postMessage({ type: 'status', s: py ? 'Running…' : 'Starting Python…' });
      booting ??= boot().catch((err) => {
        booting = null;
        throw err;
      });
      await booting;
      await py.loadPackagesFromImports(m.code, { messageCallback: (s) => postMessage({ type: 'status', s }) });
      postMessage({ type: 'status', s: 'Running…' });
      const result = await py.runPythonAsync(m.code);
      if (result !== undefined && result !== null) postMessage({ type: 'out', s: String(result) });
      postMessage({ type: 'done' });
    } catch (err) {
      postMessage({ type: 'err', s: String(err.message || err).replace(/^PythonError:\s*/, '') });
      postMessage({ type: 'done', failed: true });
    }
  }
};
