// Sorts companies into three plain groups, then ranks inside each group.
const RANK = { intern: 0, junior: 1, possible: 2, experienced: 3 };
const TECHY = /\b(ai|software|platform|data|cloud|robot\w*|app|api|saas|cyber\w*|security|agents?|automat\w*|developer|machine learning|fintech|infrastructure|compute|autonomous|digital|model|chips?|semiconductor|quantum|drones?|payments?|online|tech)\b/i;

export function rate(c, now = Date.now()) {
  c.jobs.sort((a, b) => b.software - a.software || RANK[a.level] - RANK[b.level] || (b.posted ?? '').localeCompare(a.posted ?? ''));
  const sw = c.jobs.filter(j => j.software); // groups and ranking go by software roles; hardware roles are still listed
  const n = l => sw.filter(j => j.level === l).length;
  c.counts = { intern: n('intern'), junior: n('junior'), possible: n('possible'), experienced: n('experienced') };
  c.tier = c.counts.intern + c.counts.junior ? 'apply' : sw.length ? 'pitch' : 'early';
  c.techy = c.jobs.length > 0 || TECHY.test(`${c.about} ${c.longAbout ?? ''}`);
  const days = (now - new Date(c.date)) / 864e5;
  let s = c.counts.intern ? 40 : c.counts.junior ? 32 : c.counts.possible ? 20 : 5;
  s += Math.max(0, 30 * (1 - days / 90));
  s += /seed|Series [AB]|Y Combinator/i.test(c.stage ?? '') ? 12 : /Series C/.test(c.stage ?? '') ? 6 : c.usd && c.usd < 6e7 ? 8 : 0;
  s += Math.min(8, sw.length);
  if (sw.some(j => RANK[j.level] < 2 && j.posted && now - new Date(j.posted) < 21 * 864e5)) s += 10;
  if (!c.techy) s -= 25;
  c.score = Math.round(s);
  return c;
}
