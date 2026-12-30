// Writes a message from your profile. It only uses facts in the profile; anything it can't know stays in [brackets].
const list = a => a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
const hits = (words, text) => words.filter(w => new RegExp(`(?<![a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text)).reduce((n, w) => n + w.split(/[ -]/).length, 0); // "ai gateway" says more than "model"
const shared = (p, j) => (j?.skills ?? []).filter(s => (p.skills ?? []).some(m => m.toLowerCase() === s.toLowerCase()));

/** The software role to write about: internships first, then whichever overlaps your skills most. */
export function pickRole(c, p) {
  const rank = { intern: 0, junior: 1, possible: 2 };
  return c.jobs.filter(j => j.software && j.level in rank).sort((a, b) => rank[a.level] - rank[b.level] || shared(p, b).length - shared(p, a).length)[0] ?? null;
}
/** The project closest to what the role and company do. The first project wins ties. */
export function pickProject(c, p, role) {
  let best = null, top = -1;
  for (const x of p.projects ?? []) {
    if (!x.line || x.off) continue;
    const s = 2 * hits(x.keywords ?? [], role?.title ?? '') + hits(x.keywords ?? [], `${c.about} ${(role?.skills ?? []).join(' ')}`);
    if (s > top) { best = x; top = s; }
  }
  return best;
}
export function draft(c, p) {
  const role = pickRole(c, p), project = pickProject(c, p, role), yc = c.ycBatch && c.stage === 'Y Combinator';
  const congrats = yc ? `Congrats on getting into YC (${c.ycBatch}).` : c.amount ? `Congrats on the ${c.amount}${c.stage ? ' ' + c.stage : ' raise'}.` : 'Congrats on the raise.';
  const title = role?.title.replace(/\s*\|\s*/g, ', ').replace(/\s+/g, ' ');
  const ask = role?.level === 'intern' ? `I'd like to apply for your ${title} role.`
    : role ? `I saw your opening for ${/^[aeiou]/i.test(title) ? 'an' : 'a'} ${title}. ${p.graduates ? `I graduate in ${p.graduates}, so` : 'I am still in school, so'} would you consider an intern for some of that work?`
    : 'Would you consider an engineering intern as you grow the team?';
  const both = shared(p, role).slice(0, 4);
  const start = p.start ? `I can start ${p.start}.` : 'I can start [month].';
  return [
    `Hi ${(c.founders?.[0] ?? '').split(' ')[0] || '[founder name]'},`,
    `${congrats} I'm ${p.name || '[your name]'}, ${p.school || '[school and year]'}. ${ask}`,
    `${project?.line ?? '[Something relevant you built.]'}${both.length ? ` Your posting mentions ${list(both)}, which I also use.` : ''}`,
    `[One line on why ${c.name} in particular.]`,
    `${start} My resume is attached. Are you open to a 15 minute call?`,
    [p.name || '[your name]', p.email, p.link].filter(Boolean).join('\n'),
  ].join('\n\n');
}
