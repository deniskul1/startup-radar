// Polite HTTP: timeouts, on-disk cache, and at most a few requests per host at once.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns';
import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AsyncLocalStorage } from 'node:async_hooks';

const CACHE = path.join(import.meta.dirname, '..', 'data', 'cache');
const UA = 'Mozilla/5.0 (compatible; StartupRadar/1.0; personal job search tool)';
const PER_HOST = 6;
// YC allows roughly 25 pages a minute, then answers 429. Ask for one at a time, spaced out.
const GAP = { 'www.ycombinator.com': 2500 }, BACKOFF = 25_000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MAX_BYTES = 8_000_000;
await mkdir(CACHE, { recursive: true });

const failing = new Map(); // host → failures in a row; six means stop asking until the next refresh
export const resetFailures = () => failing.clear();
/** Run fn inside trouble.run(new Set(), fn) to collect the hosts that failed to answer it. */
export const trouble = new AsyncLocalStorage();
const hosts = new Map();
async function slot(host) {
  const h = hosts.get(host) ?? { active: 0, queue: [] };
  hosts.set(host, h);
  if (h.active >= (GAP[host] ? 1 : PER_HOST)) await new Promise(r => h.queue.push(r)); else h.active++;
  if (GAP[host]) { await sleep(Math.max(0, (h.next ?? 0) - Date.now())); h.next = Date.now() + GAP[host]; }
  return () => { const next = h.queue.shift(); if (next) next(); else h.active--; };
}

function isPublicUrl(u) {
  try {
    const { protocol, hostname } = new URL(u);
    return /^https?:$/.test(protocol) && hostname.includes('.') &&
      !/^[\d.]+$/.test(hostname) && !/\.(local|localhost|internal|test)$/.test(hostname);
  } catch { return false; }
}

// Node's own lookup uses 4 threads shared with file access, so a few dead domains stall every request.
// Send all lookups through the non-blocking resolver instead, falling back only if it can't reach a DNS server.
const resolver = new Resolver({ timeout: 2500, tries: 2 });
const names = new Map();
const resolve = host => {
  if (!names.has(host)) names.set(host, resolver.resolve4(host).catch(e => { names.delete(host); throw e; }));
  return names.get(host);
};
const systemLookup = dns.lookup;
dns.lookup = (host, opts, cb) => {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  if (isIP(host) || host === 'localhost') return systemLookup(host, opts, cb);
  resolve(host).then(
    ips => opts?.all ? cb(null, ips.map(address => ({ address, family: 4 }))) : cb(null, ips[0], 4),
    e => e.code === 'ECONNREFUSED' ? systemLookup(host, opts, cb) : cb(e));
};

/** Returns { ok, status, url, text }. Never throws. ttl is in hours. */
export async function get(url, { ttl = 6, timeout = 12000 } = {}) {
  if (!isPublicUrl(url)) return { ok: false, status: 0, url, text: '' };
  const file = path.join(CACHE, createHash('sha1').update(url).digest('hex') + '.json');
  try {
    const age = (Date.now() - (await stat(file)).mtimeMs) / 3.6e6;
    if (age < Math.max(ttl, 48)) {
      const hit = JSON.parse(await readFile(file, 'utf8'));
      if (age < ttl || hit.status === 404) return hit; // "no such board" stays true for a while
    }
  } catch { /* not cached */ }
  const host = new URL(url).host, release = await slot(host);
  if ((failing.get(host) ?? 0) >= 6) { release(); trouble.getStore()?.add(host); return { ok: false, status: 0, url, text: '', error: 'skipped: site not responding' }; }
  let out;
  try {
    const ask = () => fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: AbortSignal.timeout(timeout) });
    let res = await ask();
    if (res.status === 429 && GAP[host]) { await res.body?.cancel(); await sleep(BACKOFF); res = await ask(); }
    const text = (await res.text()).slice(0, MAX_BYTES);
    failing.set(host, res.status === 429 || res.status >= 500 ? (failing.get(host) ?? 0) + 1 : 0);
    out = { ok: res.ok, status: res.status, url: res.url, text };
  } catch (e) {
    failing.set(host, (failing.get(host) ?? 0) + 1);
    out = { ok: false, status: 0, url, text: '', error: e.cause?.code || e.name };
  } finally { release(); }
  if (!out.ok && (!out.status || out.status === 429 || out.status >= 500)) trouble.getStore()?.add(host);
  // Cache real answers (including 404s); let timeouts, rate limits and server errors retry next time.
  if (out.ok || out.status === 404) await writeFile(file, JSON.stringify(out.ok ? out : { ...out, text: '' }));
  return out;
}

export async function getJson(url, opts) {
  const r = await get(url, opts);
  if (!r.ok) return null;
  try { return JSON.parse(r.text); } catch { return null; }
}

export async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const n = i++; await fn(items[n], n); }
  }));
}

export async function pruneCache(days = 7) {
  for (const f of await readdir(CACHE)) {
    if (!/^[0-9a-f]{40}\.json$/.test(f)) continue;
    const p = path.join(CACHE, f);
    if (Date.now() - (await stat(p)).mtimeMs > days * 864e5) await unlink(p);
  }
}
