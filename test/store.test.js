import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite'; // real Postgres, running in memory
import { explain, postgres } from '../lib/store.js';
import { carryOver } from '../lib/jobs.js';

const job = (n, o = {}) => ({ title: `Role ${n}`, url: `https://jobs.example.com/${n}`, location: 'Toronto', remote: false, posted: '2026-12-01T00:00:00.000Z', software: true, level: 'intern', years: null, ...o });
const co = (id, jobs = [], o = {}) => ({ id, name: id, usd: 5e6, amount: '$5M', stage: 'Seed', date: '2026-12-01T00:00:00.000Z', place: 'Toronto', country: 'CA', about: 'Robots', founders: ['Ann Lee'], website: null, sources: [{ name: 'BetaKit', url: 'https://betakit.com/x' }], jobs, totalJobs: jobs.length, counts: { intern: jobs.length }, tier: jobs.length ? 'apply' : 'early', techy: true, score: 10, ...o });
const at = h => new Date(Date.UTC(2026, 11, 1, h)).toISOString();
async function fresh() {
  const db = new PGlite(), s = postgres(async () => db);
  return { db, s, save: (h, companies) => s.save({ now: at(h), sources: { BetaKit: 1 }, skipped: { abroad: 0, unknownCountry: 0 }, companies: structuredClone(companies) }), rows: async sql => (await db.query(sql)).rows };
}

test('what goes in comes back out', async () => {
  const { s, save } = await fresh();
  assert.equal(await s.load(), null);
  await save(0, [co('acme', [job(1), job(2, { level: 'junior' })], { score: 5 }), co('beta', [], { about: 'Nul\0 byte', usd: null, amount: null, score: 9 })]);
  const d = await s.load();
  assert.deepEqual(d.companies.map(c => c.id), ['beta', 'acme']);
  const { firstSeen, lastSeen, ...j } = d.companies[1].jobs[0];
  assert.deepEqual({ ...job(1), age: null, pay: null, visa: null }, j);
  assert.equal(firstSeen, at(0)); assert.equal(lastSeen, at(0)); assert.equal(d.companies[1].usd, 5e6); assert.equal(d.companies[0].usd, null);
});
test('new roles are counted and keep their first-seen date', async () => {
  const { s, save } = await fresh();
  assert.equal((await save(0, [co('acme', [job(1)])])).newJobs, 0); // everything is new the first time, so don't say so
  assert.equal((await save(12, [co('acme', [job(1), job(2)])])).newJobs, 1);
  const d = await s.load();
  assert.equal(await s.latest(), '2');
  assert.equal(d.newJobs, 1); assert.equal(d.firstRun, at(0)); assert.equal(d.updated, at(12));
  assert.deepEqual(d.companies[0].jobs.map(j => j.firstSeen), [at(0), at(12)]);
});
test('a role closes only after two missed searches, and can reopen', async () => {
  const { s, save, rows } = await fresh(), closed = async () => (await rows('select url from jobs where closed_at is not null')).length;
  await save(0, [co('acme', [job(1), job(2)])]);
  await save(12, [co('acme', [job(2)])]); assert.equal(await closed(), 0);
  assert.equal((await s.load()).companies[0].jobs.length, 1);
  await save(24, [co('acme', [job(2)])]); assert.equal(await closed(), 0);
  assert.equal((await save(36, [co('acme', [job(2)])])).closedJobs, 1);
  await save(48, [co('acme', [job(1), job(2)])]); assert.equal(await closed(), 0);
});
test('a job site that is down does not close its roles', async () => {
  const { save, rows } = await fresh();
  await save(0, [co('acme', [job(1)])]);
  await save(48, [co('acme')]);
  assert.equal((await rows('select * from jobs where closed_at is not null')).length, 0);
});
test('a second raise is a new round; a corrected figure is not', async () => {
  const { s, save, rows } = await fresh();
  await save(0, [co('acme')]);
  await save(12, [co('acme', [], { usd: 5.5e6, amount: '$5.5M' })]);
  assert.equal((await rows('select * from rounds')).length, 1);
  await save(24, [co('acme', [], { usd: 40e6, amount: '$40M', stage: 'Series A', date: at(20) })]);
  assert.equal((await rows('select * from rounds')).length, 2);
  assert.equal((await s.load()).companies[0].amount, '$40M');
});
test('a broken search leaves the last good results alone', async () => {
  const { s, save, rows } = await fresh();
  await save(0, [co('a'), co('b'), co('c')]);
  await assert.rejects(save(12, [co('a')]), /Kept the previous results/);
  assert.equal((await s.load()).updated, at(0)); assert.equal((await rows('select * from runs')).length, 1);
});
test('the public Supabase API can read nothing', async () => {
  const { s, save, rows } = await fresh();
  await save(0, [co('acme', [job(1)])]); await s.visit('x');
  await rows('create role anon'); await rows('grant select, insert, update, delete on all tables in schema public to anon'); await rows('set role anon');
  for (const t of ['runs', 'startups', 'rounds', 'jobs', 'visitors']) assert.equal((await rows(`select * from ${t}`)).length, 0);
});
test('roles on a site that is not answering are kept for 3 days', async () => {
  const { s, save, rows } = await fresh();
  await save(0, [co('acme', [job(1), job(2, { url: 'https://jobs.lever.co/acme/2' })], { board: 'b' })]);
  const prev = (await s.load()).companies[0], down = () => co('acme', [], { unanswered: ['api.lever.co'] });
  const c = down(); assert.equal(carryOver(c, prev, at(12)), 1); // only the Lever role; the other site answered
  assert.deepEqual([c.jobs[0].url, c.board, c.totalJobs], ['https://jobs.lever.co/acme/2', 'b', 1]);
  await save(48, [c]);
  const kept = (await s.load()).companies[0].jobs;
  assert.equal(kept.length, 1); assert.equal(kept[0].lastSeen, at(0)); // still counts as last seen at the start
  assert.equal((await rows('select * from jobs where closed_at is not null')).length, 0);
  assert.equal(carryOver(down(), prev, at(80)), 0);
  assert.equal(carryOver(co('acme', [], { unanswered: [] }), prev, at(12)), 0);
});
test('connection mistakes get a useful hint', () => {
  assert.match(explain(new Error('(ENOTFOUND) tenant/user postgres.abc not found')), /doesn’t recognise this project/);
  assert.match(explain(Object.assign(new Error('x'), { code: '28P01' })), /password is wrong/);
});
test('visitors count once a month, without storing the id', async () => {
  const { s, rows } = await fresh(); await s.setup();
  assert.deepEqual(await s.visitors(at(0)), { month: 0, average: 0, months: 0 });
  for (const [id, m] of [['a', 10], ['a', 10], ['b', 10], ['a', 11], ['b', 11], ['c', 11], ['d', 11], ['a', 12]]) await s.visit(id, `2026-${m}-05T00:00:00Z`);
  assert.deepEqual(await s.visitors('2026-12-20T00:00:00Z'), { month: 1, average: 3, months: 2 }); // (2 + 4) / 2
  const all = await rows('select visitor from visitors');
  assert.equal(new Set(all.map(r => r.visitor)).size, 7); // the same browser can't be followed between months
});
