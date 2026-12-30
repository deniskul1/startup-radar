import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { refresh, progress } from './lib/refresh.js';
import { explain, store } from './lib/store.js';

// PUBLIC=1 serves the site to everyone, read-only. Otherwise only this computer can open it.
const PUBLIC = process.env.PUBLIC === '1', KEY = process.env.STATS_KEY ?? '';
const PORT = +(process.env.PORT || 4477), LOCAL = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const PAGE = path.join(import.meta.dirname, 'public', 'index.html');
if (PUBLIC && store.kind !== 'postgres') { console.error('PUBLIC=1 needs DATABASE_URL.'); process.exit(1); }

// With a database, GitHub refreshes every 12 hours, so only step in here if that has clearly stopped.
const STALE = (store.kind === 'postgres' ? 26 : 12) * 3.6e6;
// Results change twice a day, so ask the database every 5 minutes and re-read them only if there was a new search.
let cached = null, cachedRun = null, checkedAt = 0, loading = null;
const reload = async () => {
  const run = await store.latest();
  if (!cached || run !== cachedRun) { cached = await store.load(); cachedRun = run; }
  checkedAt = Date.now();
};
const load = async () => {
  if (store.kind === 'files') return store.load();
  if (!cached || Date.now() - checkedAt > 5 * 60e3) {
    loading ??= reload().finally(() => { loading = null; });
    try { await loading; } catch (e) { if (!cached) throw e; console.error(explain(e)); checkedAt = Date.now(); } // keep serving the last results
  }
  return cached;
};
const update = async () => { await refresh(); checkedAt = 0; };

const sha = s => createHash('sha256').update(s).digest();
/** Visitor numbers are for the owner: the local copy, or a browser that has the key. */
const isOwner = req => !PUBLIC || (KEY.length >= 16 && timingSafeEqual(sha(String(req.headers['x-stats-key'] ?? '')), sha(KEY)));
let visits = 0; setInterval(() => { visits = 0; }, 3.6e6).unref(); // cap on writes per hour, in case someone floods it

async function body(req) {
  let s = ''; for await (const c of req) { s += c; if (s.length > 1000) throw Object.assign(new Error('Too large'), { code: 413 }); }
  try { return JSON.parse(s || '{}') ?? {}; } catch { throw Object.assign(new Error('Bad JSON'), { code: 400 }); }
}

http.createServer(async (req, res) => {
  const send = (code, value, type = 'application/json') => {
    let out = type === 'application/json' ? JSON.stringify(value) : value; const zip = out.length > 2000 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    if (zip) out = gzipSync(out);
    res.writeHead(code, { ...(zip && { 'content-encoding': 'gzip' }), vary: 'accept-encoding', 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
    res.end(out);
  };
  try {
    if (!PUBLIC && !LOCAL.has(req.headers.host)) return send(403, { error: 'Forbidden' });
    if (req.method === 'POST' && (!req.headers['content-type']?.startsWith('application/json') || (req.headers.origin && req.headers.origin.replace(/^https?:\/\//, '') !== req.headers.host))) return send(403, { error: 'Forbidden' });
    const route = `${req.method} ${req.url.split('?')[0]}`;
    if (route === 'GET /') return send(200, await readFile(PAGE, 'utf8'), 'text/html');
    if (route === 'GET /api/data') return send(200, { data: await load(), progress });
    if (route === 'GET /api/progress') return send(200, progress);
    if (route === 'POST /api/visit') {
      const { id } = await body(req);
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return send(400, { error: 'Bad request' });
      if (PUBLIC && !isOwner(req) && visits++ < 2000) await store.visit(id);
      return send(200, {});
    }
    if (route === 'GET /api/stats') return isOwner(req) ? send(200, await store.visitors()) : send(404, { error: 'Not found' });
    send(404, { error: 'Not found' });
  } catch (e) {
    if (Number.isInteger(e.code)) return send(e.code, { error: e.message });
    console.error(explain(e));
    send(500, { error: PUBLIC ? 'Something went wrong. Try again in a minute.' : explain(e) });
  }
}).listen(PORT, PUBLIC ? '0.0.0.0' : '127.0.0.1', async () => {
  console.log(`Startup Radar is running at http://localhost:${PORT} (results from ${store.kind === 'postgres' ? 'the database' : 'this computer'})`);
  if (PUBLIC) return;
  const auto = async () => { try { const d = await load(); if (!d || Date.now() - new Date(d.updated) > STALE) await update(); } catch (e) { console.error(explain(e)); } };
  auto(); setInterval(auto, 30 * 60e3);
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Startup Radar may already be running: http://localhost:${PORT}` : e.message); process.exit(1); });
