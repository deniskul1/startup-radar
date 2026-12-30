import { collectRounds } from './funding.js';
import { carryOver, check } from './jobs.js';
import { rate } from './score.js';
import { pool, pruneCache, resetFailures } from './net.js';
import { explain, store } from './store.js';

export const progress = { running: false, step: '', done: 0, total: 0, error: null };

export async function refresh() {
  if (progress.running) return;
  Object.assign(progress, { running: true, step: 'Reading funding news', done: 0, total: 0, error: null });
  resetFailures();
  try {
    const now = new Date().toISOString();
    const { rounds, status } = await collectRounds();
    if (!rounds.length) throw new Error('No funding source could be reached. Check your internet connection.');
    const todo = rounds.filter(r => r.country !== 'XX');
    Object.assign(progress, { step: 'Checking job boards', total: todo.length });
    const one = async c => { try { await check(c); } catch (e) { c.jobs = []; c.totalJobs = 0; c.unanswered = []; c.problem = e.message; } };
    // YC pages must be read slowly, so those companies get their own lane and don't hold up the rest.
    const step = async c => { await one(c); progress.done++; }, yc = c => !!c.ycSlug;
    await Promise.all([pool(todo.filter(c => !yc(c)), 24, step), pool(todo.filter(yc), 12, step)]);
    // Sites have brief hiccups, so ask again about anything that went unanswered.
    const again = todo.filter(c => c.unanswered.length);
    if (again.length) {
      Object.assign(progress, { step: 'Rechecking sites that didn’t answer', done: 0, total: again.length });
      await new Promise(r => setTimeout(r, 3000));
      resetFailures();
      await pool(again, 8, async c => { await one(c); progress.done++; });
    }
    const before = new Map(((await store.load())?.companies ?? []).map(c => [c.id, c]));
    progress.unanswered = {}; progress.carried = 0;
    const postings = {};
    const kept = todo.filter(c => c.country === 'US' || c.country === 'CA');
    for (const c of kept) {
      for (const j of c.jobs) j.lastSeen = now;
      progress.carried += carryOver(c, before.get(c.id), now);
      for (const h of c.unanswered) progress.unanswered[h] = (progress.unanswered[h] ?? 0) + 1;
      rate(c);
      for (const j of c.jobs) { if (j.lastSeen !== now) { const t = await store.posting(j.url); if (t) postings[j.url] = t; } else if (j.software && j.level !== 'experienced' && j.text?.length > 200) postings[j.url] = j.text; delete j.text; }
      delete c.longAbout; delete c.fundingPage; delete c.source; delete c.url; delete c.unanswered;
    }
    kept.sort((a, b) => b.score - a.score);
    progress.step = 'Saving results';
    await store.save({ now, sources: status, skipped: { abroad: rounds.length - todo.length, unknownCountry: todo.length - kept.length }, companies: kept, postings });
    await pruneCache();
  } catch (e) { progress.error = explain(e); } finally { progress.running = false; progress.step = ''; }
}
