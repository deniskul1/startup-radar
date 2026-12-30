// Text helpers: HTML cleanup, RSS, money, funding stage, places, company names.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é', euro: '€', pound: '£' };
export const decode = s => (s ?? '')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&(\w+);/g, (m, n) => NAMED[n] ?? m);
export const strip = s => decode((s ?? '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Like strip, but keeps inline tags from inserting stray spaces. */
export const prose = s => decode((s ?? '').replace(/<\/(p|h\d|div|li)>|<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

export function rss(xml) {
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const tag = t => (it.match(new RegExp(`<${t}[^>]*>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</${t}>`)) ?? [])[1] ?? '';
    return { title: strip(tag('title')), link: decode(tag('link')).trim(), date: new Date(tag('pubDate')), html: tag('content:encoded') || decode(tag('description')) };
  });
}

export const links = html => [...html.matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map(m => ({ href: decode(m[1]), text: strip(m[2]) }));

const FX = { US$: 1, C$: 0.72, '€': 1.1, '£': 1.3, '₹': 0.0115 };
const UNIT = { b: 1e9, bn: 1e9, billion: 1e9, m: 1e6, mn: 1e6, mm: 1e6, million: 1e6, k: 1e3, thousand: 1e3 };
/** First money amount in the text → { usd, label }. Plain "$" means `dollar` ('US$' or 'C$'). */
export function money(text, dollar = 'US$') {
  const m = text.match(/(US\$|USD ?\$?|CA?D? ?\$|€|£|₹|\$)\s?(\d[\d,]*(?:\.\d+)?)(?:[\s-]*(billion|million|thousand|bn|mn|mm|[bmk])\b)?(?:\s*\(?(USD|CAD))?/i);
  if (!m) return null;
  let cur = m[1].toUpperCase().replace(/\s/g, '');
  cur = cur.startsWith('US') ? 'US$' : /^C/.test(cur) ? 'C$' : cur === '$' ? dollar : cur;
  if (m[4]) cur = m[4].toUpperCase() === 'CAD' ? 'C$' : 'US$';
  const n = parseFloat(m[2].replace(/,/g, '')) * (UNIT[m[3]?.toLowerCase()] ?? 1);
  if (n < 50_000) return null;
  const short = n >= 1e9 ? +(n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : Math.round(n / 1e3) + 'K';
  return { usd: Math.round(n * FX[cur]), label: (cur === 'US$' ? '$' : cur) + short };
}

export function stage(text) {
  const m = text.match(/pre[- ]?seed|series [a-h]\b|\bseed\b(?! oil)/i);
  if (!m) return null;
  const s = m[0].toLowerCase();
  return s.startsWith('pre') ? 'Pre-seed' : s === 'seed' ? 'Seed' : 'Series ' + s.at(-1).toUpperCase();
}

// ---- places ----
const US_STATES = 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|Calif\\.|Mass\\.|Colo\\.|Fla\\.|Tex\\.|Ill\\.|Wash\\.|Pa\\.|Ga\\.|N\\.C\\.|N\\.Y\\.|N\\.J\\.|Va\\.|Md\\.|Ariz\\.|Minn\\.|Mich\\.|Tenn\\.|Conn\\.|Ore\\.|Del\\.|Nev\\.|D\\.C\\.';
const US_CITIES = 'San Francisco|Bay Area|Silicon Valley|New York City|New York|NYC|Brooklyn|Manhattan|Los Angeles|San Diego|San Jose|Palo Alto|Menlo Park|Mountain View|Sunnyvale|Santa Clara|Redwood City|San Mateo|Oakland|Berkeley|Santa Monica|Irvine|El Segundo|Seattle|Bellevue|Redmond|Boston|Cambridge, Mass|Somerville|Austin|Dallas|Houston|San Antonio|Chicago|Denver|Boulder|Salt Lake City|Lehi|Miami|Tampa|Orlando|Atlanta|Raleigh|Durham|Charlotte|Nashville|Philadelphia|Pittsburgh|Washington DC|Arlington|Baltimore|Detroit|Ann Arbor|Minneapolis|Phoenix|Scottsdale|Las Vegas|Columbus|Cincinnati|Cleveland|Indianapolis|St\\. Louis|Kansas City|Milwaukee|Madison|New Orleans|Jersey City|Hoboken|South San Francisco|Foster City|Pasadena|Fremont|Reno|Honolulu|Omaha|Huntsville|Charleston|Richmond, V|Stamford|New Haven|Providence|Princeton';
const CA_PLACES = 'Ontario|Qu[eé]bec|British Columbia|Alberta|Manitoba|Saskatchewan|Nova Scotia|New Brunswick|Newfoundland|Toronto|Vancouver|Montr[eé]al|Ottawa|Calgary|Edmonton|Waterloo|Kitchener|Mississauga|Halifax|Winnipeg|Kelowna|Markham|Hamilton, Ont|Fredericton|Saskatoon|Regina|Burnaby|Canada|Canadian';
const OTHER = 'United Kingdom|\\bUK\\b|England|London(?!, Ont)|Britain|British(?! Columbia)|Scotland|Ireland|Dublin|France|French|Paris|Germany|German|Berlin|Munich|Spain|Madrid|Barcelona|Portugal|Lisbon|Italy|Italian|Milan|Netherlands|Dutch|Amsterdam|Belgium|Switzerland|Swiss|Zurich|Austria|Vienna|Sweden|Swedish|Stockholm|Malm|Norway|Oslo|Denmark|Copenhagen|Finland|Helsinki|Estonia|Tallinn|Latvia|Lithuania|Vilnius|Poland|Warsaw|Czech|Prague|Romania|Ukraine|Kyiv|Greece|Athens|Turkey|T[uü]rkiye|Turkish|Istanbul|Israel|Israeli|Tel Aviv|Dubai|\\bUAE\\b|Abu Dhabi|Saudi|Riyadh|Egypt|Cairo|Nigeria|Lagos|Kenya|Nairobi|South Africa|Cape Town|India|Indian(?!a)|Bengaluru|Bangalore|Mumbai|Delhi|Hyderabad|Chennai|Pune|Gurugram|Pakistan|Bangladesh|Sri Lanka|Nepal|China|Chinese|Beijing|Shanghai|Shenzhen|Hangzhou|Hong Kong|Taiwan|Taipei|Japan|Japanese|Tokyo|Korea|Seoul|Singapore|Malaysia|Indonesia|Jakarta|Vietnam|Thailand|Bangkok|Philippines|Manila|Australia|Sydney|Melbourne|New Zealand|Auckland|Kiwi|Brazil|S[aã]o Paulo|Mexico(?! City, MO)|Colombia|Bogot|Argentina|Chile|Peru|Europe|European|Iceland|Luxembourg|Malta|Cyprus|Hungary|Budapest|Bulgaria|Serbia|Croatia';
const RX = {
  OTHER: new RegExp(`\\b(?:${OTHER.replace('Mexico(?!', '(?<!New )Mexico(?!').replace('Malm', 'Malm[oö]')})(?!\\p{L})`, 'iu'),
  CA: new RegExp(`\\b(${CA_PLACES})(?![\\w])`, 'i'),
  CAcode: /,\s*(ON|QC|BC|AB|MB|SK|NS|NB|NL|PE)\b/,
  US: new RegExp(`\\b(${US_CITIES}|${US_STATES})(?!\\w)`, 'i'),
  UScode: /,\s*(A[LKZR]|C[AOT]|D[CE]|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])\b/,
  USname: /United States|\bU\.?S\.?A?\b/,
};
/** Country of a short place string: 'US' | 'CA' | 'XX' (elsewhere) | null (can't tell). */
export function country(place) {
  if (!place) return null;
  // "Noida, UP, IN" and "Berlin, DE" are India and Germany, not Indiana and Delaware.
  if (/,\s*[A-Z]{2},\s*IN\s*$/.test(place) || (/,\s*(IN|DE)\s*$/.test(place) && RX.OTHER.test(place))) return 'XX';
  if (RX.USname.test(place) || RX.UScode.test(place)) return 'US';
  if (RX.CAcode.test(place) || /\bCanada\b/i.test(place)) return 'CA';
  if (RX.CA.test(place) && !/Ontario, Calif/i.test(place)) return 'CA';
  if (RX.US.test(place) && !RX.OTHER.test(place.replace(/New England/i, ''))) return 'US';
  if (RX.OTHER.test(place)) return 'XX';
  return RX.US.test(place) ? 'US' : null;
}
/** "SAN MATEO, Calif." → "San Mateo, Calif."; leaves short acronyms and mixed case alone. */
export const title = s => s.split(', ').map((p, i) => /^[^\p{Ll}]{4,}$/u.test(p) && !/^[A-Z.]+\.$/.test(p) && !(i && p.length < 4) ? p.toLowerCase().replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase()) : p).join(', ');
/** Finds "Boston-based", "based in Austin, Texas", or a press-release dateline. */
export function locate(text) {
  const W = "(?:St\\.|D\\.C\\.|U\\.S\\.|[A-Z][\\p{L}'’]*)", P = `${W}(?: ${W}){0,3}`;
  for (const rx of [
    new RegExp(`(${P}(?:, ${P})?)[-‑– ]based\\b`, 'u'),
    new RegExp(`(?:based|headquartered|headquarters) in (?:the )?(${P}(?:, ${P})?)`, 'u'),
    /(?:^|\. |\s)([A-Z][A-Z .'’-]{2,30}(?:, [A-Z][\w.]+(?: [A-Z][a-z]+)?)?),? (?:and [A-Z ,.a-z]+)?,? ?[A-Z][a-z]{2,8}\.? \d{1,2}, 20\d\d\s*\/PRNewswire/u,
    /\b(Canadian|Swedish|German|French|British|Israeli|Indian|Chinese|Japanese|Dutch|Turkish|Italian)(?:-led)? (?:\w+ ){0,3}(?:startup|company|firm|unicorn)/,
  ]) {
    const m = text.match(rx);
    if (!m) continue;
    const place = title(m[1].replace(/^(The|A|An|In)\s+/, '').trim());
    const c = country(place);
    if (c) return { place: /^(Canadian|Swedish|German|French|British|Israeli|Indian|Chinese|Japanese|Dutch|Turkish|Italian)$/.test(place) ? null : place, country: c };
  }
  return null;
}

// ---- company names ----
const VERB = '(?:raises|raised|has raised|secures|secured|closes|closed|lands|landed|nabs|gets|snags|bags|banks|hits|nets|scores|pulls in|picks up|announces|completes|locks in|brings in|receives|emerges)';
const NOUN = '(?:startup|start-up|company|firm|maker|platform|provider|developer|unicorn|fintech|insurtech|biotech|lab|operator|specialist|builder|manufacturer)';
export function nameFromHeadline(headline) {
  const h = headline.replace(/^(exclusive|breaking|report)\s*[:|-]\s*/i, '');
  const m = h.match(new RegExp(`^(.+?)\\s+(?:just\\s+|also\\s+)?${VERB}\\b`, 'i'));
  if (!m) return null;
  let n = m[1].replace(/,.*$/, '').replace(/[’']s$/, '').trim();
  const after = n.match(new RegExp(`^.*\\b${NOUN}\\b\\s+(.+)$`, 'i'));
  if (after && /^\p{Lu}|\d/u.test(after[1])) n = after[1];
  n = n.replace(/^.*?(?:-based|-led|-backed|-owned|-founded|[Ff]ast-growing|[’']s)\s+(?=\p{L}|\d)/u, '').replace(/ (?:Triples|Doubles|Grows|Surpasses|Hits)\b.*$/, '').replace(/^(?:AI|The) (?=\p{Lu}\p{Ll}+ (?:AI|Labs)$)/u, '').trim();
  if (new RegExp(`\\b${NOUN}s?$`).test(n) || n.split(/\s+/).length > 4) return null;
  // Every word of a real name is capitalised (or a joiner); "Former SpaceX welder" is a sentence fragment.
  const words = n.split(/\s+/);
  if (words.length > 1 && !words.every(w => /^[\p{Lu}\d&+]/u.test(w) || /^(of|the|and|for|de|by)$/.test(w))) return null;
  if (/^(With|After|Former|How|Why|This|These|Startups?)\b/.test(n) || /[$€£]/.test(n) || isPlace(n)) return null;
  return words.length > 1 ? title(n) : n;
}
/** Funds, public offerings, deals and round-ups that look like startup raises but aren't. */
export const notStartupRound = t => /\b(ETF|IPO|offering|acquires?|acquisition|private placement|warrants?|convertible bonds|valuation cap|biggest|largest|report|roundup|week in review|sells|final close|new funds?|debut fund|(?:venture|growth|equity|credit|seed) fund|fund (?:[IVX]+|\d)\b|credit facility|bridge financing|post-IPO|Nasdaq|NYSE|TSXV?)\b/i.test(t);
export const isInvestor = n => /\b(Ventures?|Capital|Partners|Equity|Fund|Investments?|Bank|Holdings|University|Foundation|Advisors|Asset Management)$|^University\b/i.test(n);
export const key = n => n.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/\b(inc|corp|ltd|llc|co)\b\.?/g, '').replace(/[^a-z0-9]/g, '');
/** True when the whole string is just a place, e.g. "Saskatoon". */
export const isPlace = n => new RegExp(`^(?:${US_CITIES}|${US_STATES}|${CA_PLACES})$`, 'i').test(n);
