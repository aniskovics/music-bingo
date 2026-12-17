// Minimal headless Chrome driver over the DevTools protocol, plus a static file server.
// No dependencies: uses the installed Google Chrome and Node's built-in WebSocket.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep } from 'node:path';

const CHROME = process.env.CHROME_PATH || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(existsSync);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain' };

export async function serve(root) {
  const extra = new Map();
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (extra.has(path)) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(extra.get(path)); return; }
    const file = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
    if (!file.startsWith(resolve(root) + sep)) { res.writeHead(403); res.end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  // Fonts from Google are blocked in tests: the page must work with its fallbacks.
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, put: (p, html) => extra.set(p, html), close: () => server.close() };
}

export async function launch() {
  if (!CHROME) throw new Error('Google Chrome not found. Set CHROME_PATH.');
  const dir = await mkdtemp(join(tmpdir(), 'bingo-chrome-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run',
    '--no-default-browser-check', '--disable-gpu', '--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1:9, MAP fonts.gstatic.com 127.0.0.1:9', 'about:blank'],
  { stdio: 'ignore' });
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await new Promise(r => setTimeout(r, 100));
    try { port = (await readFile(join(dir, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; } catch {}
  }
  if (!port) throw new Error('Chrome did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map(), listeners = new Set();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else for (const l of listeners) l(m);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable');
  await send('Runtime.enable');
  const errors = [];
  listeners.add(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  });
  const page = {
    errors,
    send,
    async size(width, height, mobile = false) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    },
    async media(media) { await send('Emulation.setEmulatedMedia', { media }); },
    async goto(url) {
      let l;
      const loaded = new Promise(r => { l = m => { if (m.method === 'Page.loadEventFired') r(); }; listeners.add(l); });
      const nav = await send('Page.navigate', { url });
      if (nav.loaderId) await loaded; // a change of #hash only has no loaderId and no load event
      listeners.delete(l);
    },
    async eval(fn, ...args) {
      const r = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async until(fn, ms = 5000) {
      const end = Date.now() + ms;
      for (;;) {
        if (await page.eval(fn)) return;
        if (Date.now() > end) throw new Error(`timed out waiting for ${fn}`);
        await new Promise(r => setTimeout(r, 50));
      }
    },
  };
  return {
    page,
    async close() { ws.close(); proc.kill(); await new Promise(r => setTimeout(r, 200)); await rm(dir, { recursive: true, force: true }); },
  };
}

// Runs in the page: every song square must show its whole title, unbroken, at a readable size.
export const measureCells = (selector, minPt) => {
  const pt = px => px * 72 / 96;
  const out = { cells: 0, overflow: [], tooSmall: [], brokenWords: [], under8pt: [], centres: 0, badCentres: [] };
  for (const card of document.querySelectorAll(selector)) {
    for (const cell of card.querySelectorAll('.cell')) {
      if (cell.classList.contains('centre')) {
        out.centres++;
        const words = [...cell.querySelectorAll('.bingo3 span')].map(s => s.textContent);
        const angle = getComputedStyle(cell.querySelector('.bingo3')).transform;
        const c = cell.getBoundingClientRect(), b = cell.querySelector('.bingo3').getBoundingClientRect();
        const inside = b.left >= c.left - 0.5 && b.right <= c.right + 0.5 && b.top >= c.top - 0.5 && b.bottom <= c.bottom + 0.5;
        const m = angle.match(/matrix\(([^,]+), ([^,]+)/);
        const deg = m ? Math.round(Math.atan2(+m[2], +m[1]) * 180 / Math.PI) : 0;
        if (words.join(' ') !== 'BINGO BINGO BINGO' || deg !== -45 || !inside) out.badCentres.push({ words, deg, inside });
        continue;
      }
      out.cells++;
      const t = cell.querySelector('.t'), text = t.textContent;
      const size = pt(parseFloat(getComputedStyle(t).fontSize));
      if (t.scrollWidth > t.clientWidth + 0.5 || t.offsetHeight > cell.clientHeight + 0.5) out.overflow.push(text);
      if (size < minPt - 0.01) out.tooSmall.push(`${text} (${size.toFixed(1)}pt)`);
      if (size < 8) out.under8pt.push(`${text} (${size.toFixed(1)}pt)`);
      // A word split over two lines shows up as more than one line box for that word.
      const node = t.firstChild;
      if (node) {
        let i = 0;
        // A break right after a hyphen ("Cherry-" / "coloured") is a natural break, so each part is checked on its own.
        for (const w of text.split(' ')) {
          let j = i;
          for (const part of w.split(/(?<=-)/)) {
            const r = document.createRange(); r.setStart(node, j); r.setEnd(node, j + part.length);
            const tops = new Set([...r.getClientRects()].map(x => Math.round(x.top)));
            if (tops.size > 1) { out.brokenWords.push(`${w} in "${text}"`); break; }
            j += part.length;
          }
          i += w.length + 1;
        }
      }
    }
  }
  return out;
};

// The songs the browser tests use: the fixture, or a real playlist given as BINGO_SONGS=path (.csv export or .txt).
export async function fixtureSongs() {
  const { readFile } = await import('node:fs/promises');
  const file = process.env.BINGO_SONGS;
  if (!file) return readFile(new URL('../fixtures/songs.txt', import.meta.url), 'utf8');
  const text = await readFile(file, 'utf8');
  if (!/\.csv$/i.test(file)) return text;
  const { songsFromExport } = await import('../../src/core.js');
  const r = songsFromExport(text);
  if (r.error) throw new Error(r.error);
  return r.text;
}
