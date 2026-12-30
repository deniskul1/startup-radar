import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildPrompt, postingText, writeMessage } from './lib/ai.js';
import { pickRole } from './public/draft.js';
import { refresh, progress } from './lib/refresh.js';
import { explain, readOr, saveJson, store } from './lib/store.js';

const PORT = +(process.env.PORT || 4477), HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const TRACK = path.join(import.meta.dirname, 'data', 'my-tracker.json');
const PROFILE = path.join(import.meta.dirname, 'data', 'profile.json');
const PAGE = path.join(import.meta.dirname, 'public', 'index.html');
const MAX_AGE = 12 * 3.6e6;
const STATUSES = ['saved', 'applied', 'contacted', 'hidden', ''];
let writing = Promise.resolve();

// With a database, GitHub refreshes every 12 hours, so only step in here if that has clearly stopped.
const STALE = store.kind === 'postgres' ? 26 * 3.6e6 : MAX_AGE;
let cached = null, cachedAt = 0;
const load = async () => { if (store.kind === 'files') return store.load(); if (!cached || Date.now() - cachedAt > 5 * 60e3) { cached = await store.load(); cachedAt = Date.now(); } return cached; };
const update = async () => { await refresh(); cached = null; };
const tracker = () => readOr(TRACK, {});
const text = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const cleanProfile = p => ({
  ...Object.fromEntries(['name', 'school', 'graduates', 'email', 'link', 'start'].map(k => [k, text(p[k], 200)])),
  resume: text(p.resume, 12000),
  skills: (Array.isArray(p.skills) ? p.skills : []).map(s => text(s, 40)).filter(Boolean).slice(0, 80),
  projects: (Array.isArray(p.projects) ? p.projects : []).slice(0, 10).map(x => ({ name: text(x?.name, 100), line: text(x?.line, 800), ...(x?.off === true && { off: true }), keywords: (Array.isArray(x?.keywords) ? x.keywords : []).map(k => text(k, 40)).filter(Boolean).slice(0, 60) })),
});
async function body(req) {
  let s = ''; for await (const c of req) { s += c; if (s.length > 60_000) throw Object.assign(new Error('Too large'), { code: 413 }); }
  try { return JSON.parse(s || '{}'); } catch { throw Object.assign(new Error('Bad JSON'), { code: 400 }); }
}

http.createServer(async (req, res) => {
  const send = (code, value, type = 'application/json') => { res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(type === 'application/json' ? JSON.stringify(value) : value); };
  try {
    // Only this computer's own pages may talk to the app.
    if (!HOSTS.has(req.headers.host)) return send(403, { error: 'Forbidden' });
    if (req.method === 'POST' && (!req.headers['content-type']?.startsWith('application/json') || (req.headers.origin && !HOSTS.has(req.headers.origin.replace('http://', ''))))) return send(403, { error: 'Forbidden' });
    const route = `${req.method} ${req.url.split('?')[0]}`;
    if (route === 'GET /') return send(200, await readFile(PAGE, 'utf8'), 'text/html');
    if (route === 'GET /draft.js') return send(200, await readFile(path.join(path.dirname(PAGE), 'draft.js'), 'utf8'), 'text/javascript');
    if (route === 'POST /api/profile') { const p = cleanProfile(await body(req) ?? {}); await saveJson(PROFILE, p); return send(200, p); }
    if (route === 'GET /api/data') return send(200, { data: await load(), tracker: await tracker(), profile: await readOr(PROFILE, {}), progress });
    if (route === 'GET /api/progress') return send(200, progress);
    if (route === 'POST /api/refresh') { update(); return send(202, progress); }
    if (route === 'POST /api/write' || route === 'POST /api/prompt') {
      const { id, wish } = await body(req);
      const c = (await load())?.companies.find(c => c.id === id);
      if (!c) return send(404, { error: 'That company is no longer in the list. Reload the page.' });
      const p = await readOr(PROFILE, {}), role = pickRole(c, p), saved = role ? { [role.url]: await store.posting(role.url) } : {}, w = text(wish, 500);
      if (route === 'POST /api/write') return send(200, await writeMessage(c, p, saved, w));
      const { system, user } = buildPrompt(c, p, await postingText(role, saved), w);
      return send(200, { prompt: system + '\n\n' + user });
    }
    if (route === 'POST /api/track') {
      const { id, status, note } = await body(req);
      if (typeof id !== 'string' || !/^[a-z0-9]{1,80}$/.test(id) || (status !== undefined && !STATUSES.includes(status)) || (note !== undefined && typeof note !== 'string')) return send(400, { error: 'Bad request' });
      const job = writing.then(async () => {
        const all = await tracker(), cur = all[id] ?? {};
        if (status !== undefined) cur.status = status;
        if (note !== undefined) cur.note = note.slice(0, 5000);
        cur.at = new Date().toISOString();
        if (cur.status || cur.note) all[id] = cur; else delete all[id];
        await saveJson(TRACK, all);
        return all;
      });
      writing = job.catch(() => {});
      return send(200, await job);
    }
    send(404, { error: 'Not found' });
  } catch (e) { send(Number.isInteger(e.code) ? e.code : 500, { error: explain(e) }); }
}).listen(PORT, '127.0.0.1', async () => {
  console.log(`Startup Radar is running at http://localhost:${PORT} (results from ${store.kind === 'postgres' ? 'the database' : 'this computer'})`);
  const auto = async () => { try { const d = await load(); if (!d || Date.now() - new Date(d.updated) > STALE) await update(); } catch (e) { console.error(explain(e)); } };
  auto(); setInterval(auto, 30 * 60e3);
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Startup Radar may already be running: http://localhost:${PORT}` : e.message); process.exit(1); });
