// Where results live: Postgres when DATABASE_URL is set, otherwise JSON files in data/.
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = path.join(import.meta.dirname, '..'), DATA = path.join(ROOT, 'data');
export async function saveJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file + '.tmp', JSON.stringify(value));
  await rename(file + '.tmp', file);
}
export const readOr = async (file, empty) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return empty; throw e; } };

const FILE = path.join(DATA, 'companies.json');
export const files = {
  kind: 'files',
  load: () => readOr(FILE, null),
  visit: async () => {}, visitors: async () => null, // counted only with a database
  /** result: { now, sources, skipped, companies } */
  async save({ now, sources, skipped, companies }) {
    const old = await files.load(), before = new Map((old?.companies ?? []).map(c => [c.id, c]));
    let fresh = 0;
    for (const c of companies) {
      const prev = before.get(c.id), urls = new Map((prev?.jobs ?? []).map(j => [j.url, j.firstSeen]));
      c.firstSeen = prev?.firstSeen ?? now;
      for (const j of c.jobs) { j.firstSeen = urls.get(j.url) ?? now; if (!urls.has(j.url)) fresh++; }
    }
    await saveJson(FILE, { updated: now, firstRun: old?.firstRun ?? now, newJobs: old ? fresh : 0, sources, skipped, companies });
  },
  close: async () => {},
};

// Postgres can't store NUL characters, which scraped pages sometimes contain.
const json = v => JSON.stringify(v, (_, x) => typeof x === 'string' ? x.replaceAll('\0', '') : x);

const CLOSE_AFTER_HOURS = 30; // missed by at least two 12-hour runs
/** connect() returns a client with query(text, params) and release(). */
export function postgres(connect, end = async () => {}) {
  const using = async fn => { const c = await connect(); try { return await fn(c); } finally { c.release?.(); } };
  let ready;
  const setup = () => ready ??= readFile(path.join(ROOT, 'db', 'schema.sql'), 'utf8').then(sql => using(c => (c.exec ?? c.query).call(c, sql))).catch(e => { ready = null; throw e; });
  return {
    kind: 'postgres', setup,
    async save({ now, sources, skipped, companies }) {
      await setup();
      return using(async db => {
        const q = async (sql, ...p) => (await db.query(sql, p)).rows;
        await q('begin');
        try {
          await q('select pg_advisory_xact_lock(4477)'); // one writer at a time
          const [prev] = await q('select startups from runs order by id desc limit 1');
          // Losing most sources at once means something broke; keep the last good results instead.
          if (prev && companies.length < prev.startups * 0.4) throw new Error(`Only ${companies.length} startups found, down from ${prev.startups}. Kept the previous results.`);
          const jobs = companies.flatMap(c => c.jobs.map(j => ({ ...j, startup_id: c.id })));
          const [{ id: run }] = await q('insert into runs (finished_at, sources, skipped, startups, open_jobs) values ($1, $2, $3, $4, $5) returning id', now, json(sources), json(skipped), companies.length, jobs.length);

          await q(`insert into startups (id, name, about, place, country, website, founders, team, yc_batch, yc_slug, board, careers, matched_by, techy, tier, score, total_jobs, counts, first_seen, last_run)
            select id, name, about, place, country, website, coalesce(founders, '[]'), team, "ycBatch", "ycSlug", board, careers, "matchedBy", techy, tier, score, coalesce("totalJobs", 0), counts, $2, $3
            from jsonb_to_recordset($1::jsonb) as x(id text, name text, about text, place text, country text, website text, founders jsonb, team int, "ycBatch" text, "ycSlug" text, board text, careers text, "matchedBy" text, techy boolean, tier text, score int, "totalJobs" int, counts jsonb)
            on conflict (id) do update set name = excluded.name, about = excluded.about, place = excluded.place, country = excluded.country, website = excluded.website, founders = excluded.founders, team = excluded.team,
              yc_batch = excluded.yc_batch, yc_slug = excluded.yc_slug, board = excluded.board, careers = excluded.careers, matched_by = excluded.matched_by, techy = excluded.techy, tier = excluded.tier, score = excluded.score,
              total_jobs = excluded.total_jobs, counts = excluded.counts, last_run = excluded.last_run`, json(companies.map(({ jobs, ...c }) => c)), now, run);

          // The same round is often reported again with a slightly different figure, so update it rather than adding a second.
          const last = new Map((await q('select distinct on (startup_id) id, startup_id, amount_usd from rounds order by startup_id, announced_at desc, id desc')).map(r => [r.startup_id, r]));
          const rounds = companies.map(c => {
            const r = last.get(c.id), same = r && (!r.amount_usd || !c.usd || Math.abs(Math.log(Number(r.amount_usd) / c.usd)) < 0.4);
            return { id: same ? Number(r.id) : null, startup_id: c.id, amount_usd: c.usd, amount: c.amount, stage: c.stage, announced_at: c.date, sources: c.sources };
          });
          const cols = 'x(id bigint, startup_id text, amount_usd bigint, amount text, stage text, announced_at timestamptz, sources jsonb)';
          await q(`update rounds r set amount_usd = coalesce(x.amount_usd, r.amount_usd), amount = coalesce(x.amount, r.amount), stage = coalesce(x.stage, r.stage), announced_at = x.announced_at, sources = x.sources from jsonb_to_recordset($1::jsonb) as ${cols} where r.id = x.id`, json(rounds.filter(r => r.id)));
          await q(`insert into rounds (startup_id, amount_usd, amount, stage, announced_at, sources) select startup_id, amount_usd, amount, stage, announced_at, sources from jsonb_to_recordset($1::jsonb) as ${cols}`, json(rounds.filter(r => !r.id)));

          await q(`insert into jobs (url, startup_id, title, location, remote, level, software, years, pay, visa, age, posted_at, first_seen, last_seen, last_run)
            select distinct on (url) url, startup_id, title, location, coalesce(remote, false), level, software, years, pay, visa, age, posted, $2::timestamptz, coalesce("lastSeen", $2::timestamptz), $3::bigint
            from jsonb_to_recordset($1::jsonb) as x(url text, startup_id text, title text, location text, remote boolean, level text, software boolean, years int, pay text, visa text, age text, posted timestamptz, "lastSeen" timestamptz)
            on conflict (url) do update set startup_id = excluded.startup_id, title = excluded.title, location = excluded.location, remote = excluded.remote, level = excluded.level, software = excluded.software, years = excluded.years,
              pay = excluded.pay, visa = excluded.visa, age = excluded.age, posted_at = excluded.posted_at, last_seen = excluded.last_seen, last_run = excluded.last_run, closed_at = null`, json(jobs), now, run);

          // Close jobs that have been missing for over a day, but only at startups checked now and on job sites that answered now.
          const closed = await q(`update jobs j set closed_at = $2 from startups s
            where s.id = j.startup_id and s.last_run = $1 and j.closed_at is null and j.last_seen < $2::timestamptz - make_interval(hours => ${CLOSE_AFTER_HOURS})
              and exists (select 1 from jobs k where k.last_seen = $2 and split_part(k.url, '/', 3) = split_part(j.url, '/', 3)) returning j.url`, run, now);
          const [{ n }] = await q('select count(*)::int as n from jobs where first_seen = $1', now);
          const [stats] = await q('update runs set new_jobs = case when id = (select min(id) from runs) then 0 else $2::int end, closed_jobs = $3 where id = $1 returning new_jobs, closed_jobs', run, n, closed.length);
          await q('commit');
          return { newJobs: stats.new_jobs, closedJobs: stats.closed_jobs };
        } catch (e) { await q('rollback').catch(() => {}); throw e; }
      });
    },
    async load() {
      await setup();
      return using(async db => {
        const q = async (sql, ...p) => (await db.query(sql, p)).rows;
        const [run] = await q('select *, (select min(finished_at) from runs) as first_run from runs order by id desc limit 1');
        if (!run) return null;
        const iso = d => d ? new Date(d).toISOString() : null;
        const startups = await q('select s.*, r.amount_usd, r.amount, r.stage, r.announced_at, r.sources from startups s join lateral (select * from rounds where startup_id = s.id order by announced_at desc, id desc limit 1) r on true where s.last_run = $1 order by s.score desc, s.id', run.id);
        const jobs = Map.groupBy(await q('select url, startup_id, title, location, remote, level, software, years, pay, visa, age, posted_at, first_seen, last_seen from jobs where last_run = $1 and closed_at is null', run.id), j => j.startup_id);
        const rank = { intern: 0, junior: 1, possible: 2, experienced: 3 };
        return {
          updated: iso(run.finished_at), firstRun: iso(run.first_run), newJobs: run.new_jobs, sources: run.sources, skipped: run.skipped,
          companies: startups.map(s => ({
            id: s.id, name: s.name, about: s.about, place: s.place, country: s.country, website: s.website, founders: s.founders, team: s.team, ycBatch: s.yc_batch, ycSlug: s.yc_slug, board: s.board, careers: s.careers, matchedBy: s.matched_by,
            techy: s.techy, tier: s.tier, score: s.score, totalJobs: s.total_jobs, counts: s.counts, firstSeen: iso(s.first_seen),
            usd: s.amount_usd === null ? null : Number(s.amount_usd), amount: s.amount, stage: s.stage, date: iso(s.announced_at), sources: s.sources,
            jobs: (jobs.get(s.id) ?? []).map(j => ({ title: j.title, url: j.url, location: j.location, remote: j.remote, posted: iso(j.posted_at), age: j.age, pay: j.pay, visa: j.visa, software: j.software, level: j.level, years: j.years, firstSeen: iso(j.first_seen), lastSeen: iso(j.last_seen) }))
              .sort((a, b) => b.software - a.software || rank[a.level] - rank[b.level] || (b.posted ?? '').localeCompare(a.posted ?? '') || a.url.localeCompare(b.url)),
          })),
        };
      });
    },
    /** Id of the newest search: a tiny query that says whether load() would return anything new. */
    latest: async () => { await setup(); return String((await using(db => db.query('select max(id) as id from runs'))).rows[0].id); },
    /** Counts a browser once a month. The id is random, and hashing it with the month means months can't be linked. */
    async visit(id, now = new Date()) {
      const month = new Date(now).toISOString().slice(0, 7);
      await using(db => db.query('insert into visitors (month, visitor) values ($1, $2) on conflict do nothing', [month, createHash('sha256').update(month + id).digest('hex')]));
    },
    /** { month: this month so far, average: per month, months: how many } */
    async visitors(now = new Date()) {
      const month = new Date(now).toISOString().slice(0, 7);
      const rows = (await using(db => db.query('select month, count(*)::int as n from visitors group by month'))).rows, full = rows.filter(r => r.month !== month);
      const use = full.length ? full : rows; // this month is unfinished, so leave it out once there is a finished one
      return { month: rows.find(r => r.month === month)?.n ?? 0, average: use.length ? Math.round(use.reduce((n, r) => n + r.n, 0) / use.length) : 0, months: full.length };
    },
    close: end,
  };
}

/** Turns common connection mistakes into something a person can act on. */
export function explain(e) {
  const m = `${e.code ?? ''} ${e.message}`;
  if (/28P01|password authentication/i.test(m)) return 'The database password is wrong. Check DATABASE_URL.';
  if (/tenant|user not found/i.test(m)) return 'Supabase doesn’t recognise this project. Copy the "Session pooler" string again, and check the project isn’t paused.';
  if (/ENODATA|ENOTFOUND|ENETUNREACH|EHOSTUNREACH/.test(m)) return 'Can’t find the database. Use the "Session pooler" connection string from Supabase, not the direct one.';
  if (/ECONNREFUSED|ETIMEDOUT|timeout/i.test(m)) return 'The database isn’t answering. Check in Supabase that the project isn’t paused.';
  return e.message;
}

async function open(url) {
  let host; try { host = new URL(url).hostname; } catch { throw new Error('DATABASE_URL isn’t a valid address. If the password has symbols like @ or #, reset it to letters and numbers only.'); }
  if (url.includes('[YOUR-PASSWORD]')) throw new Error('Replace [YOUR-PASSWORD] in DATABASE_URL with your database password.');
  const { default: pg } = await import('pg');
  const clean = new URL(url); clean.searchParams.delete('sslmode');
  const local = /^(localhost|127\.0\.0\.1)$/.test(host);
  const ca = host.endsWith('.supabase.com') || host.endsWith('.supabase.co') ? await readFile(path.join(ROOT, 'db', 'supabase-root-ca.crt'), 'utf8') : undefined;
  const pool = new pg.Pool({ connectionString: clean.href, max: 3, connectionTimeoutMillis: 15000, idleTimeoutMillis: 30000, ssl: local ? false : { rejectUnauthorized: true, ca } });
  pool.on('error', e => console.error('Database connection dropped:', e.message)); // the pool reconnects by itself
  return postgres(() => pool.connect(), () => pool.end());
}

try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
export const store = process.env.DATABASE_URL ? await open(process.env.DATABASE_URL.trim()) : files;
