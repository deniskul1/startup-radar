// Collects recent rounds. Each source yields { name, usd, amount, stage, date, place, country, about, founders, website, source, url }.
import { get, getJson } from './net.js';
import { rss, links, prose, strip, decode, money, stage, locate, country, nameFromHeadline, notStartupRound, isInvestor, key } from './text.js';

export const WINDOW_DAYS = 90;
const recent = d => d instanceof Date && !isNaN(d) && Date.now() - d < WINDOW_DAYS * 864e5 && d - Date.now() < 2 * 864e5;
const sentence = (s, n = 240) => { const t = s.trim(); if (t.length <= n) return t; const c = t.slice(0, n); return c.slice(0, c.lastIndexOf(' ')) + '…'; };
const foundersFrom = html => {
  const m = prose(html).match(/(?:[Ff]ounded|[Ll]aunched) (?:in \d{4} )?by (?:CEO |co-founders? )?((?:\p{Lu}[\p{L}.'’-]+ ?){2,4}(?:(?:, and |, | and )(?:\p{Lu}[\p{L}.'’-]+ ?){2,4})*)/u);
  return m ? m[1].split(/, and |, | and /).map(s => s.trim()).filter(s => s.includes(' ') && s.length < 40).slice(0, 5) : [];
};
const SOCIAL = /(betakit|alleywatch|techcrunch|siliconangle|prnewswire|thesaasnews|linkedin|twitter|x|facebook|youtube|instagram|google|crunchbase|bloomberg|reuters|wikipedia|github|medium|substack|ycombinator|strictlyvc|cision|businesswire|globenewswire|apple|theglobeandmail|cbc|canada|forbes)\.\w+$/;
/** The link in an article whose text or domain is the company's own name. */
export function companySite(html, name) {
  const k = key(name);
  for (let { href, text } of links(html)) {
    const wrapped = href.match(/prnewswire\.com\/c\/link\/.*[?&]u=([^&]+)/); // press-release tracking links
    if (wrapped) try { href = decodeURIComponent(wrapped[1]); } catch { continue; }
    let host; try { host = new URL(href).hostname.replace(/^www\./, ''); } catch { continue; }
    if (SOCIAL.test(host)) continue;
    const h = key(host.split('.').slice(0, -1).join(''));
    if (key(text) === k || h === k || (k.length > 4 && h.includes(k))) return `https://${new URL(href).hostname}/`;
  }
  return null;
}
const giantUnstaged = r => r.usd > 5e8 && !r.stage; // asset managers and debt deals, not startups

async function alleywatch() {
  const out = [];
  const pages = await Promise.all(Array.from({ length: 9 }, (_, i) => get(`https://www.alleywatch.com/feed/?paged=${i + 1}`, { ttl: i ? 24 : 3 })));
  for (const it of pages.flatMap(p => rss(p.text)).filter(i => recent(i.date))) {
    if (/Daily Funding Report|Weekly Notable/.test(it.title)) {
      for (const [, h, body] of it.html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3|<hr|$)/g)) {
        const m = strip(h).match(/^(.+?)\s+[–-]\s+(\$[\d.,]+\s?[BMK]?)/);
        if (!m) continue;
        const text = prose(body.replace(/<span class="aw-industry-tag[\s\S]*?<\/span>/g, ''));
        const loc = locate(text);
        const about = (text.match(/^(.*?)(?=, has raised|, raised| Founded by |\. )/) ?? [, text])[1];
        out.push({
          name: m[1], ...pick(money(m[2])), stage: stage(text), date: it.date,
          place: loc?.place ?? (/New York Tech/.test(it.title) ? 'New York' : null), country: loc?.country ?? 'US',
          about: sentence(about), founders: foundersFrom(body), website: null,
          fundingPage: (body.match(/https:\/\/funding\.alleywatch\.com\/companies\/[\w-]+/) ?? [])[0],
          source: 'AlleyWatch', url: it.link,
        });
      }
    } else if (/\braises\b/i.test(it.title) && !notStartupRound(it.title)) {
      const name = nameFromHeadline(it.title);
      if (name) out.push({ name, ...pick(money(it.title)), stage: stage(prose(it.html)), date: it.date, place: 'New York', country: 'US', about: it.title.replace(/^.*? to (?=[A-Z])/, ''), founders: [], website: companySite(it.html, name), source: 'AlleyWatch', url: it.link });
    }
  }
  return out;
}
const pick = m => ({ usd: m?.usd ?? null, amount: m?.label ?? null });

async function betakit() {
  const pages = await Promise.all([1, 2].map(p => get(`https://betakit.com/tag/funding/feed/${p > 1 ? '?paged=' + p : ''}`, { ttl: 3 })));
  const main = await get('https://betakit.com/feed/', { ttl: 3 });
  const out = [];
  for (const it of [...pages, main].flatMap(p => rss(p.text)).filter(i => recent(i.date))) {
    if (!/\b(raises?|secures?|closes|lands|nabs|banks|leads|round|seed|series [a-e])\b/i.test(it.title) || notStartupRound(it.title) || /\b(gets|feds|government|grant|removal deal|receivership)\b/i.test(it.title)) continue;
    const amt = money(it.title, 'C$') ?? money(prose(it.html), 'C$');
    if (!amt) continue;
    const text = prose(it.html).replace(/^.*?(?=The news:|\p{Lu})/u, '');
    let name = (it.title.match(/ (?:investment|round) in (\p{Lu}[\w.]*(?: \p{Lu}[\w.]*)*)/u) ?? [])[1] ?? nameFromHeadline(it.title);
    if (!name) {
      const l = links(it.html).find(l => { try { return l.text && l.text.length < 32 && new URL(l.href).pathname === '/' && !SOCIAL.test(new URL(l.href).hostname.replace('www.', '')); } catch { return false; } });
      if (l) name = l.text;
    }
    if (!name || isInvestor(name)) continue;
    const loc = locate(it.title + '. ' + text);
    const city = (it.title.match(/^(Edmonton|Toronto|Vancouver|Calgary|Ottawa|Montr[eé]al|Waterloo|Halifax|Winnipeg)\b/) ?? [])[1];
    if (loc?.country === 'XX') continue;
    out.push({ name, ...pick(amt), stage: stage(it.title) ?? stage(text.slice(0, 900)), date: it.date, place: city ?? loc?.place ?? 'Canada', country: city ? 'CA' : loc?.country ?? 'CA', about: it.title, founders: foundersFrom(it.html), website: companySite(it.html, name), source: 'BetaKit', url: it.link });
  }
  return out;
}

async function saasnews() {
  const r = await get('https://www.thesaasnews.com/rss/', { ttl: 3 });
  return rss(r.text).filter(i => recent(i.date) && /raises/i.test(i.title)).map(it => {
    const text = prose(it.html.replace(/^[\s\S]*?<\/p>/, ''));
    const name = nameFromHeadline(it.title), loc = locate(text);
    const site = (it.html.match(/Company Website:\s*<a href="([^"?]+)/) ?? [])[1];
    return name && { name, ...pick(money(it.title)), stage: stage(it.title), date: it.date, place: loc?.place ?? null, country: loc?.country ?? null, about: sentence((text.match(/^.*?[a-z]\.(?= )/) ?? [text])[0]), founders: foundersFrom(it.html), website: site ?? companySite(it.html, name), source: 'The SaaS News', url: it.link };
  }).filter(Boolean);
}

async function headlines(label, urls, { fullText = true } = {}) {
  const pages = await Promise.all(urls.map(u => get(u, { ttl: 3 })));
  const seen = new Set(), out = [];
  const items = pages.flatMap(p => rss(p.text)).filter(i => recent(i.date) && !seen.has(i.link) && seen.add(i.link));
  await Promise.all(items.map(async it => {
    const amt = money(it.title), name = amt && !notStartupRound(it.title) && nameFromHeadline(it.title);
    if (!name || isInvestor(name)) return;
    let html = it.html;
    if (fullText) {
      const page = await get(it.link, { ttl: 168 });
      html = (page.text.match(/<article[\s\S]*?<\/article>|<div class="[^"]*entry-content[\s\S]*?<\/main>/i) ?? [page.text.replace(/<(header|nav|footer)\b[\s\S]*?<\/\1>/gi, '')])[0];
    }
    const loc = locate(it.title) ?? locate(prose(it.html)) ?? locate(prose(html).slice(0, 6000));
    out.push({ name, ...pick(amt), stage: stage(it.title) ?? stage(prose(html).slice(0, 5000)), date: it.date, place: loc?.place ?? null, country: loc?.country ?? null, about: it.title, founders: foundersFrom(html), website: companySite(html, name), source: label, url: it.link });
  }));
  return out;
}
const techcrunch = () => headlines('TechCrunch', ['https://techcrunch.com/category/fundraising/feed/', 'https://techcrunch.com/category/fundraising/feed/?paged=2', 'https://techcrunch.com/category/startups/feed/', 'https://techcrunch.com/category/venture/feed/']);
const siliconangle = () => headlines('SiliconANGLE', ['https://siliconangle.com/tag/funding/feed/', 'https://siliconangle.com/tag/funding/feed/?paged=2']);
const geekwire = () => headlines('GeekWire', ['https://www.geekwire.com/feed/']);

async function prnewswire() {
  const pages = await Promise.all([1, 2, 3, 4, 5, 6].map(p => get(`https://www.prnewswire.com/news-releases/financial-services-latest-news/venture-capital-list/?page=${p}&pagesize=100`, { ttl: p === 1 ? 3 : 24, timeout: 20000 })));
  const cards = pages.flatMap(p => [...p.text.matchAll(/<a class="newsreleaseconsolidatelink[^"]*" href="([^"]+)">[\s\S]*?<h3>\s*<small>([^<]+)<\/small>([\s\S]*?)<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/g)]);
  const out = [], seen = new Set();
  await Promise.all(cards.map(async ([, href, when, h, blurb]) => {
    const t = strip(h), date = /ET/.test(when) && /20\d\d/.test(when) ? new Date(when.replace(/,? \d\d:\d\d ET/, '') + ' 12:00') : new Date();
    if (seen.has(href) || /langspan/.test(h) || !recent(date) || notStartupRound(t)) return;
    seen.add(href);
    const amt = money(t), name = amt && nameFromHeadline(t);
    if (!name || isInvestor(name)) return;
    const page = await get('https://www.prnewswire.com' + href, { ttl: 168 });
    const body = (page.text.match(/<section class="release-body[\s\S]*?<\/section>/) ?? [page.text])[0];
    const text = prose(body), loc = locate(text.slice(0, 2500));
    out.push({ name, ...pick(amt), stage: stage(t) ?? stage(text.slice(0, 2500)), date, place: loc?.place ?? null, country: loc?.country ?? null, about: sentence(strip(blurb).replace(/^.*?\/PRNewswire\/ --\s*/, '') || t), founders: foundersFrom(body), website: companySite(body, name), source: 'PR Newswire', url: 'https://www.prnewswire.com' + href });
  }));
  return out;
}

/** YC invests in a whole batch at once, so a company is "fresh" from joining until about four months after Demo Day. */
async function yc() {
  const y = new Date().getFullYear(), day = 864e5;
  const batches = [y - 1, y, y + 1].flatMap(v => ['winter', 'spring', 'summer', 'fall'].map((s, i) => ({ slug: `${s}-${v}`, start: new Date(v, i * 3, 1) })))
    .filter(b => Date.now() - b.start < 195 * day && b.start - Date.now() < 60 * day);
  const lists = await Promise.all(batches.map(async b => (await getJson(`https://yc-oss.github.io/api/batches/${b.slug}.json`, { ttl: 12 }) ?? []).map(c => ({ c, start: b.start }))));
  return lists.flat().filter(({ c }) => c.isHiring).map(({ c, start }) => {
    const place = (c.all_locations || '').split(';')[0].replace(/, USA$/, '').trim() || null;
    const demoDay = +start + 75 * day; // approximate; the UI shows the batch name, never this date
    return { name: c.name, usd: 500_000, amount: '$500K', stage: 'Y Combinator', ycBatch: c.batch, ycSlug: c.slug, date: new Date(Math.min(Date.now(), demoDay)), place, country: country(c.all_locations?.split(';')[0]), about: c.one_liner, longAbout: c.long_description, team: c.team_size, founders: [], website: c.website, source: 'Y Combinator', url: c.url };
  });
}

export const SOURCES = { AlleyWatch: alleywatch, BetaKit: betakit, 'The SaaS News': saasnews, TechCrunch: techcrunch, SiliconANGLE: siliconangle, GeekWire: geekwire, 'PR Newswire': prnewswire, 'Y Combinator': yc };

export function merge(rounds) {
  const by = new Map();
  for (const r of rounds) {
    const k = key(r.name); if (!k) continue;
    const cur = by.get(k);
    if (!cur) { by.set(k, { ...r, id: k, sources: [{ name: r.source, url: r.url }] }); continue; }
    if (!cur.sources.some(s => s.name === r.source)) cur.sources.push({ name: r.source, url: r.url });
    // Several write-ups of one round: keep the earliest date. A clearly different amount is a newer round: keep the newest.
    const same = !cur.usd || !r.usd || cur.ycSlug || r.ycSlug || Math.abs(Math.log(cur.usd / r.usd)) < 0.4;
    const priced = r.usd && (!cur.usd || (cur.ycSlug && !r.ycSlug) || (!same && r.date > cur.date));
    if (priced) Object.assign(cur, { usd: r.usd, amount: r.amount, stage: r.stage ?? (same ? cur.stage : null), date: r.date });
    else if (same && !r.ycSlug && r.date < cur.date) cur.date = r.date;
    for (const f of ['place', 'country', 'website', 'fundingPage', 'stage', 'ycSlug', 'ycBatch', 'team', 'longAbout']) cur[f] ??= r[f];
    if (!cur.founders.length) cur.founders = r.founders;
    if ((r.about?.length ?? 0) > (cur.about?.length ?? 0) && !cur.ycSlug) cur.about = r.about;
  }
  return [...by.values()];
}

export async function collectRounds(log = () => {}) {
  const status = {}, all = [];
  await Promise.all(Object.entries(SOURCES).map(async ([name, fn]) => {
    try { const r = (await fn()).filter(x => !giantUnstaged(x) && !/\.vc\/?$/.test(x.website ?? '')); status[name] = r.length; all.push(...r); } catch (e) { status[name] = 'error: ' + e.message; }
    log(`${name}: ${status[name]}`);
  }));
  return { rounds: merge(all), status };
}
