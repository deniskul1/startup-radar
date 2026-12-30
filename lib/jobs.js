// Finds a company's website and its real job board, then reads the open roles.
import { get, getJson, trouble } from './net.js';
import { links, strip, key, country, locate, decode } from './text.js';
import { classify } from './classify.js';
import { skillsIn } from './skills.js';

const STOP = new Set('about their which while where there these those startup company companies platform based provides provider develops developer building builds using helps helping raises raised million funding round series founded years first through across other people making technology technologies solutions services business businesses customers teams world leading enables that with from into more than have been will your they them over also'.split(' '));
export const keywords = t => new Set((t ?? '').toLowerCase().match(/[a-z][a-z-]{4,}/g)?.filter(w => !STOP.has(w)).map(w => w.replace(/(ing|ies|es|s|ed)$/, '')) ?? []);
// Words nearly every startup uses; sharing them proves nothing.
const GENERIC = 'agent system operat product work custom busines enterpris organization manage market data software develop engineer industr commercial infrastructure growth invest venture capital partner lead announc today scale support experience process automat intelligence power servic public offer design create network digital online live real deliver improve includ access time national global human research tool application code grow'.split(' ');
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** Does this text describe the company that raised, or just another company with the same name? */
export function sameCompany(c, text, { needName = true } = {}) {
  const t = text.toLowerCase(), k = key(c.name);
  if (needName && !key(text).includes(k)) return false;
  const host = hostOf(c.website);
  if (host && !c.siteGuessed && t.includes(host)) return true;
  if (c.founders?.some(f => t.includes(f.toLowerCase()))) return true;
  // A same-name web address that isn't this company's settles it: extend.app is not paywithextend.com.
  if (host && !c.siteGuessed && k.length > 3) for (const [, d] of t.matchAll(/\b((?:[\w-]+\.)+(?:com|ai|io|co|app|dev|org|so))\b/g)) if (key(d.split('.').at(-2)).includes(k)) return false;
  const kw = [...keywords(`${c.about} ${c.longAbout ?? ''}`.replaceAll(c.name, ''))].filter(w => !GENERIC.some(g => w.startsWith(g)));
  const seen = keywords(text), hits = kw.filter(w => seen.has(w)).length;
  return k.length >= 9 ? hits >= 1 : hits > 0 && hits >= Math.min(kw.length, Math.max(2, kw.length * 0.3));
}

async function findWebsite(c) {
  if (c.website) return;
  if (c.fundingPage) {
    const r = await get(c.fundingPage, { ttl: 168 });
    const u = [...r.text.matchAll(/href="(https?:\/\/[^"]+)"/g)].map(m => m[1]).find(u => !/alleywatch|google|doubleclick|x\.com|twitter|linkedin|facebook|instagram|youtube|crunchbase/.test(u));
    if (u) { c.website = u; return; }
  }
  const b = key(c.name); if (b.length < 3) return;
  const bare = b.replace(/(ai|labs?|technologies|health|robotics)$/, '');
  const guesses = [...new Set([`${b}.com`, `${b}.ai`, `${b}.io`, `${b}.co`, `${b}.dev`, `get${b}.com`, `try${b}.com`, `${b}hq.com`, ...(bare !== b && b.endsWith('ai') ? [`${bare}.ai`] : [])])];
  const pages = await Promise.all(guesses.map(g => get(`https://${g}/`, { ttl: 96, timeout: 6000 })));
  for (const p of pages) if (p.ok && sameCompany(c, metaAndText(p.text))) { c.website = `https://${new URL(p.url).hostname}/`; c.siteGuessed = true; return; }
}
const metaAndText = h => [...h.matchAll(/<meta[^>]+content="([^"]{10,})"/gi)].map(m => decode(m[1])).join(' ') + ' ' + strip(h);

const BOARD_LINKS = [
  ['ashby', /(?:jobs\.ashbyhq\.com|api\.ashbyhq\.com\/posting-api\/job-board)\/([\w.%-]+)/gi],
  ['greenhouse', /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=)?([\w-]+)|boards-api\.greenhouse\.io\/v1\/boards\/([\w-]+)/gi],
  ['lever', /jobs\.lever\.co\/([\w.-]+)|api\.lever\.co\/v0\/postings\/([\w.-]+)/gi],
  ['workable', /apply\.workable\.com\/(?:api\/v1\/widget\/accounts\/)?([\w-]+)/gi],
  ['rippling', /ats\.rippling\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([\w-]+)\/jobs/gi],
];
export function boardsIn(html) {
  const found = new Map();
  for (const [kind, rx] of BOARD_LINKS) for (const m of html.replace(/\\\//g, '/').matchAll(rx)) {
    const slug = decodeURIComponent(m[1] ?? m[2] ?? '');
    if (slug && !/^(embed|api|js|static|assets|j|v1)$/i.test(slug)) found.set(kind + slug.toLowerCase(), { kind, slug });
  }
  return [...found.values()].slice(0, 3);
}

const iso = d => { const t = new Date(d); return d && !isNaN(t) ? t.toISOString() : null; };
const READ = {
  async ashby(s) {
    const j = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(s)}`, { ttl: 8 });
    return j?.jobs?.filter(x => x.isListed !== false).map(x => ({ title: x.title, url: x.jobUrl, location: [x.location, ...(x.secondaryLocations ?? []).map(l => l.location)].filter(Boolean).join('; '), countryHint: x.address?.postalAddress?.addressCountry, remote: x.isRemote, posted: iso(x.publishedAt), type: x.employmentType, department: `${x.department} ${x.team}`, text: x.descriptionPlain ?? '' }));
  },
  async greenhouse(s) {
    const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs?content=true`, { ttl: 8 });
    return j?.jobs?.map(x => ({ title: x.title, url: x.absolute_url, location: x.location?.name ?? '', posted: iso(x.first_published ?? x.updated_at), department: x.departments?.map(d => d.name).join(' '), text: strip(decode(x.content)) }));
  },
  async lever(s) {
    const j = await getJson(`https://api.lever.co/v0/postings/${s}?mode=json`, { ttl: 8, timeout: 5000 });
    return Array.isArray(j) ? j.map(x => ({ title: x.text, url: x.hostedUrl, location: x.categories?.allLocations?.join('; ') ?? x.categories?.location ?? '', countryHint: x.country, posted: iso(x.createdAt), type: x.categories?.commitment, department: x.categories?.team, text: `${x.descriptionPlain ?? ''} ${(x.lists ?? []).map(l => l.text + ' ' + strip(l.content)).join(' ')} ${x.additionalPlain ?? ''}` })) : null;
  },
  async workable(s) {
    const j = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${s}?details=true`, { ttl: 8 });
    return j?.jobs?.map(x => ({ title: x.title, url: x.url, location: [x.city, x.state, x.country].filter(Boolean).join(', '), countryHint: x.country, remote: x.telecommuting, posted: iso(x.published_on), type: x.employment_type, department: x.department, text: strip(x.description) }));
  },
  async rippling(s) {
    const j = await getJson(`https://api.rippling.com/platform/api/ats/v1/board/${s}/jobs`, { ttl: 8 });
    if (!Array.isArray(j)) return null;
    const by = new Map();
    for (const x of j) { const o = by.get(x.uuid); if (o) o.location += '; ' + x.workLocation?.label; else by.set(x.uuid, { title: x.name, url: x.url, location: x.workLocation?.label ?? '', department: x.department?.label, posted: null, text: '' }); }
    return [...by.values()];
  },
};
const PAGE = { ashby: s => `https://jobs.ashbyhq.com/${encodeURIComponent(s)}`, greenhouse: s => `https://job-boards.greenhouse.io/${s}`, lever: s => `https://jobs.lever.co/${s}`, workable: s => `https://apply.workable.com/${s}`, rippling: s => `https://ats.rippling.com/${s}/jobs` };

async function ycJobs(slug) {
  const r = await get(`https://www.ycombinator.com/companies/${slug}/jobs`, { ttl: 11 });
  const m = r.text.match(/data-page="([^"]+)"/);
  if (!m) return null;
  let props; try { props = JSON.parse(decode(m[1])).props; } catch { return null; }
  // YC publishes only relative ages ("5 months"), so no posting date is claimed.
  return (props.jobPostings ?? []).map(x => ({ title: x.title, url: 'https://www.ycombinator.com' + x.url, location: x.location ?? '', posted: null, age: x.createdAt, type: x.type, department: x.prettyRole, minExperience: x.minExperience, pay: x.salaryRange, visa: x.visa, text: (x.skills ?? []).join(', ') }));
}

const ISO_COUNTRY = h => !h ? null : /^(us|usa|united states.*)$/i.test(h) ? 'US' : /^(ca|can|canada)$/i.test(h) ? 'CA' : 'XX';
function inNorthAmerica(j) {
  const parts = (j.location || '').split(/;|\s\/\s/).map(s => country(s));
  if (parts.some(p => p === 'US' || p === 'CA')) return true;
  if (/north america/i.test(j.location)) return true;
  if (/\(IN\)|\(GB\)/.test(j.location)) return false;
  const hint = ISO_COUNTRY(j.countryHint);
  return hint ? hint !== 'XX' : !parts.includes('XX');
}

// Sites the job lists are read from, and where each one's job links point.
const JOB_SITES = { 'www.ycombinator.com': /ycombinator\.com/, 'api.ashbyhq.com': /ashbyhq\.com/, 'boards-api.greenhouse.io': /greenhouse\.io|gh_jid/, 'api.lever.co': /lever\.co/, 'apply.workable.com': /workable\.com/, 'api.rippling.com': /rippling\.com/ };

/** enrich(), plus c.unanswered: the job sites that failed to answer for this company. */
export async function check(c) {
  const failed = new Set();
  await trouble.run(failed, () => enrich(c));
  c.unanswered = [...failed].filter(h => JOB_SITES[h]);
}
/** Roles seen in the last 3 days on a site that isn't answering now are kept, not dropped. */
export function carryOver(c, prev, now) {
  if (!c.unanswered?.length || !prev) return 0;
  const have = new Set(c.jobs.map(j => j.url));
  const kept = prev.jobs.filter(j => !have.has(j.url) && c.unanswered.some(h => JOB_SITES[h].test(j.url)) && new Date(now) - new Date(j.lastSeen ?? 0) < 72 * 3.6e6);
  if (!kept.length) return 0;
  if (!c.board) { c.board = prev.board; c.matchedBy = prev.matchedBy; }
  c.jobs.push(...kept); c.totalJobs = (c.totalJobs ?? 0) + kept.length;
  return kept.length;
}

/** Adds website, board, jobs and how the board was matched to company c (mutates it). */
export async function enrich(c) {
  await findWebsite(c);
  let boards = [], how = null, careers = null;
  if (c.website) {
    const home = await get(c.website, { ttl: 24, timeout: 8000 });
    if (home.ok) {
      boards = boardsIn(home.text);
      if (!c.country) c.country = locate(strip(home.text))?.country ?? null;
      const own = hostOf(home.url), pages = new Set();
      for (const l of links(home.text)) {
        if (!/career|\bjobs?\b|join[- ]?us|join (?:the|our) team|hiring|work (?:with|at)/i.test(l.text + ' ' + l.href)) continue;
        try { const u = new URL(l.href, home.url); if (/^https?:$/.test(u.protocol) && (hostOf(u.href).endsWith(own) || /notion\.(site|so)|gem\.com|breezy|dover|wellfound|workatastartup|welcometothejungle/.test(u.host)) && !u.hash) pages.add(u.href); } catch { /* bad link */ }
      }
      const listed = [...pages].slice(0, 3);
      careers = listed[0] ?? null;
      if (!boards.length) {
        const tries = listed.length ? listed : [new URL('/careers', home.url).href, new URL('/jobs', home.url).href];
        const got = await Promise.all(tries.map(u => get(u, { ttl: 24, timeout: 8000 })));
        for (const g of got) if (g.ok) { boards.push(...boardsIn(g.text)); if (!careers && /career|job|join/i.test(g.url) && /career|open (?:roles|positions)|join/i.test(strip(g.text).slice(0, 4000))) careers = g.url; }
      }
      if (boards.length) how = 'linked from company site';
    }
  }
  let jobs = [], board = null;
  for (const b of boards) {
    const j = await READ[b.kind](b.slug);
    // A site can link to an investor's or customer's board, so the board must carry this company's name or describe it.
    const slug = key(b.slug), own = [key(c.name), key(hostOf(c.website).split('.').slice(-2)[0])].some(n => n.length > 2 && (slug.includes(n.slice(0, 12)) || (slug.length > 3 && n.includes(slug))));
    if (j && (own || sameCompany(c, j.slice(0, 6).map(x => x.text).join(' ')))) { jobs.push(...j); board ??= PAGE[b.kind](b.slug); }
  }
  if (!board) {
    how = null;
    const n = c.name.toLowerCase().replace(/[^a-z0-9 .-]/g, '').trim(), h = hostOf(c.website);
    const slugs = [...new Set([key(c.name), n.replace(/[ .]+/g, '-'), h.split('.')[0], h])].filter(s => s && s.length > 2).slice(0, 4);
    const attempt = async (kinds, list) => (await Promise.all(list.flatMap(s => kinds.filter(k => k === 'ashby' || !s.includes('.')).map(async kind => ({ kind, slug: s, jobs: await READ[kind](s) })))))
      .filter(t => t.jobs?.length).find(t => sameCompany(c, t.jobs.slice(0, 6).map(j => j.text).join(' ')));
    // Lever slows down under many lookups, so it gets a single guess and only when the others miss.
    const hit = await attempt(['ashby', 'greenhouse'], slugs) ?? await attempt(['lever'], slugs.slice(0, 1));
    if (hit) { jobs = hit.jobs; board = PAGE[hit.kind](hit.slug); how = 'matched by description'; }
  }
  if (c.ycSlug) {
    const y = await ycJobs(c.ycSlug);
    const have = new Set(jobs.map(j => key(j.title)));
    if (y?.length) { jobs.push(...y.filter(j => !have.has(key(j.title)))); board ??= `https://www.ycombinator.com/companies/${c.ycSlug}/jobs`; how ??= 'listed on YC'; }
  }
  // Only trust job locations to place a company when most of them agree.
  if (!c.country && jobs.length) { const na = jobs.filter(j => ['US', 'CA'].includes(country(j.location)) || ['US', 'CA'].includes(ISO_COUNTRY(j.countryHint))); if (na.length > jobs.length / 2) c.country = na.filter(j => country(j.location) === 'CA').length > na.length / 2 ? 'CA' : 'US'; }
  const seen = new Set();
  const usable = jobs.filter(j => j.title && inNorthAmerica(j) && !seen.has(j.url) && seen.add(j.url));
  c.totalJobs = usable.length;
  c.jobs = usable.map(j => ({ ...j, ...classify(j) })).filter(j => j.tech).map(({ title, url, location, remote, posted, age, pay, visa, software, level, years, text }) => ({ title: title.trim(), url, location, remote: !!remote || /remote/i.test(location), posted, age, pay, visa, software, level, years, skills: skillsIn(text ?? ''), text }));
  c.board = board; c.careers = careers; c.matchedBy = board ? how : null;
  return c;
}
