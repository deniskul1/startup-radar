// One full search, then exit. This is what the 12-hour GitHub schedule runs.
import { refresh, progress } from './lib/refresh.js';
import { explain, store } from './lib/store.js';
if (process.env.CI && store.kind !== 'postgres') { console.error('DATABASE_URL is not set. Add it under Settings > Secrets and variables > Actions.'); process.exit(1); }
const t = Date.now();
try {
  await refresh();
  if (progress.error) throw new Error(progress.error);
  const d = await store.load(), n = k => d.companies.filter(c => c.tier === k).length;
  console.log(`${d.companies.length} companies in ${Math.round((Date.now() - t) / 1000)}s: ${n('apply')} with intern/junior roles, ${n('pitch')} hiring engineers, ${n('early')} with nothing posted. ${d.newJobs} new roles. Saved to ${store.kind === 'postgres' ? 'the database' : 'data/'}.`);
  console.log(d.sources, d.skipped);
  if (Object.keys(progress.unanswered).length) console.log('Job sites that didn’t answer, by number of startups:', progress.unanswered, `Kept ${progress.carried} roles from earlier searches.`);
} catch (e) { console.error(explain(e)); process.exitCode = 1; } finally { await store.close(); }
