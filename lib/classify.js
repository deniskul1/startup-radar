// Decides whether a posting is technical, and whether a student or new grad could realistically get it.
const TECH = /\b(software|swe|sde|developer|full[- ]?stack|front[- ]?end|back[- ]?end|web|mobile|ios|android|machine learning|ml|ai|data (?:scien|engineer|analy)\w*|devops|sre|infrastructure|platform|security|embedded|firmware|robotics|programmer|engineer(?:ing)?|research (?:scientist|engineer|intern)|computer vision|qa|technical staff|hardware|electrical|mechanical)\b/i;
const NOT_TECH = /\b(sales|account|marketing|recruit\w*|talent|customer success|business development|partnerships?|finance|legal|counsel|hr|people|community|content|social media|brand|copywriter|operations manager|executive assistant|office|growth manager|revenue|gtm|bdr|sdr|nurse|clinical|technician|accountant|product manager|product marketing|go[- ]to[- ]market|video|designer)\b/i;
const INTERN = /\b(interns?|internships?|co-?op|working student|student (?:developer|engineer|researcher))\b/i;
const JUNIOR = /\b(new[- ]?grad(?:uate)?s?|junior|jr\.?|entry[- ]level|early[- ]career|university grad\w*|recent grad\w*|graduate (?:software|engineer)|apprentice|associate (?:software|engineer|developer|data)|(?:engineer|developer|swe|sde) (?:I|1)(?!\w)|residency)\b/i;
const SENIOR = /\b(senior|sr\.?|staff(?! software engineer intern)|principal|lead|head|director|vp|vice president|chief|cto|manager|architect|distinguished|experienced|(?:engineer|developer|swe|sde) (?:II|III|IV|2|3|4)|mid[- ]?(?:level|senior))\b/i;
const FOUNDING = /\bfounding\b/i;
const SOFTWARE = /\b(software|swe|sde|full[- ]?stack|front[- ]?end|back[- ]?end|web|ios|android|firmware|embedded|machine learning|ml|ai|learning|data (?:scien|engineer|infra|analy)\w*|devops)\b/i;
const HARDWARE = /\b(mechanical|electrical|mechatronics?|hardware|rf|radar|pcb|nuclear|reactor|manufacturing|materials?|photonics?|quantum|optical|supply chain|build engineer|test engineer|quality|chemical|process|civil|structural|maritime|propulsion|systems engineering|mission|it support|field|surgical|diagnostics|industrial|design engineer|power|thermal|avionics|fleet|facilities|construction|maintenance|dsp|gnc)\b/i;
const EVERGREEN = /\b(general (?:application|interest)|talent (?:pool|community|network)|open application|don'?t see|future opportunit)/i;

/** Highest minimum years of experience asked for, or null if none is stated. */
export function minYears(text) {
  let max = null;
  for (const m of text.matchAll(/(\d{1,2})\s*(?:\+|(?:-|–|—|to)\s*\d{1,2}\s*\+?)?\s*(?:years?|yrs?)\b(?=(.{0,70}))/gi)) {
    const around = text.slice(Math.max(0, m.index - 40), m.index) + m[2];
    if (+m[1] <= 15 && /experience|building|developing|writing|working|shipping|professional|industry|background/i.test(around) && !/\b(ago|vest|founded|over the (?:last|past)|founders?|our team|combined)\b/i.test(around)) max = Math.max(max ?? 0, +m[1]);
  }
  return max;
}

/** level: intern | junior | possible | experienced */
export function classify({ title, text = '', type = '', department = '', minExperience = '' }) {
  const intern = INTERN.test(title) || /^intern(ship)?$/i.test(type);
  const tech = !EVERGREEN.test(title) && !NOT_TECH.test(title) && (TECH.test(title.replace(/\bAI\b/i, m => (intern || /engineer|scien|research|develop/i.test(title)) ? m : '')) || (intern && /engineering|software|research|\br&d\b/i.test(department)));
  const years = minExperience ? (/any|new grads/i.test(minExperience) ? 0 : parseInt(minExperience) || null) : minYears(text);
  let level;
  if (intern) level = 'intern';
  else if (JUNIOR.test(title) && !SENIOR.test(title.replace(JUNIOR, ''))) level = 'junior';
  else if (SENIOR.test(title)) level = 'experienced';
  else if (years !== null && years >= 3) level = 'experienced';
  else if (/new grads ok/i.test(minExperience)) level = 'junior';
  else {
    const welcomes = /\b(new|recent) grad(?:uate)?s?\b|\bearly[- ]career\b|\bentry[- ]level\b|\bno (?:prior )?(?:professional )?experience (?:required|necessary)/i.test(text) && !/\b(?:not|isn['’]t)\b[^.]{0,40}\b(?:new grad|entry[- ]level|early[- ]career|junior)/i.test(text);
    if (welcomes && (years ?? 0) <= 1) level = 'junior';
    else if (years !== null && years <= 1) level = 'junior';
    else level = FOUNDING.test(title) ? 'experienced' : 'possible';
  }
  if (level === 'junior' && years >= 4) level = 'experienced'; // e.g. "Engineer I-II" asking for five years
  const software = tech && (SOFTWARE.test(title) || !HARDWARE.test(title));
  return { tech, software, level, years };
}
