import { canonicalizeSkill, normalizeTerm, SKILL_ALIASES } from './aliasMap.js';

export const list = value => Array.isArray(value) ? value : [];
export const clean = value => typeof value === 'string' ? value.trim() : '';
export const SKILL_CATEGORIES = new Set(['technical','soft','tools','frameworks','languages','queryLanguages','humanLanguages','databases','cloud','cloudTechnologies']);
export const textKey = value => clean(value).normalize('NFKC').replace(/\s+/gu, ' ').toLowerCase();
export const literalKey = value => clean(value).normalize('NFC').replace(/\s+/gu, ' ');
export const exactExcerpt = (text, source) => Boolean(literalKey(text)) && literalKey(text) === literalKey(source);
// Literal source quote membership, with boundaries for words and symbols.
export function sourceContains(source,value) {
  const text=textKey(source),needle=textKey(value);
  if(!needle)return false;
  let i=text.indexOf(needle);
  while(i>=0){
    const before=text[i-1]||'',after=text[i+needle.length]||'';
    if(!/[\p{L}\p{N}+#]/u.test(before)&&!/[\p{L}\p{N}+#]/u.test(after))return true;
    i=text.indexOf(needle,i+1);
  }
  return false;
}
export const isCautiousContext = text => /\b(?:no|not|never|without|lack(?:s|ing)?|limited|basic|beginner|learning|studying|aspir(?:ing|e)|interest(?:ed)?|exposure|observ(?:ed|ing)|assisted|shadow(?:ed|ing)|familiar(?:ity)?|training|coursework|team (?:used|managed|led|developed|built)|colleagues?|supervised by|lack of|unverified|alternative|alternatives|replace|replacing|instead of|evaluated|considered|planned|aim(?:ed|ing)?|would|will|hope|seeking|in progress|incomplete|expired)\b/iu.test(text);

export function isAtomicSkill(value) {
  const text = clean(value);
  // Named capabilities only. Complex clauses, licences and duration must be
  // recorded as structured profile facts rather than checkbox attestations.
  return Boolean(text && text.length <= 160 && !/[\n;:!?(),/]|\b(?:and|or|either|plus|years?|months?|days?|hours?|minimum|at least|professional experience|experience with|experience in|certif(?:ied|ication|icate)|licen[cs]e|degree|diploma|registration|registered|proficien(?:t|cy)|fluency|fluent|native|advanced|expert|senior|junior|must|required|preferred|valid|current|level|grade|qualification|clearance|eligib(?:le|ility))\b/iu.test(text) && !isCautiousContext(text));
}

// Qualified candidate skill labels may be preserved verbatim in a document
// (e.g. Basic Excel), without counting as an unqualified exact match or
// being promoted into a stronger claim.
export function isDocumentSkill(source, profile) {
  if (source.atomic) return true;
  if (source.sourceType !== 'skill' || list(profile.skills?.uncertain).some(u=>skillEquivalent(u,source.text))) return false;
  const text=clean(source.text);
  if (/\b(?:no|not|never|without|learning|aspir(?:e|ing)|interested|wanted|unverified|incomplete|expired)\b/iu.test(text))return false;
  return /^(?:basic|beginner|intermediate|advanced|fluent|native|conversational)\s+[^;!?]+$/iu.test(text) ||
    /^.+?\s*\((?:basic|beginner|intermediate|advanced|fluent|native|conversational)\)$/iu.test(text);
}

export function canAttestRequirement(req) {
  const key = String(req?.category || '').replace(/^skills\./, '');
  return String(req?.category || '').startsWith('skills.') && SKILL_CATEGORIES.has(key) &&
    req.applicable !== false && req.attestable !== false && !req.options?.length && isAtomicSkill(req.requirement) &&
    (!req.sourceQuote || !/\b(?:years?|months?|certif(?:ied|ication|icate)|licen[cs]e|degree|diploma|registration|registered|fluent|fluency|proficien(?:t|cy)|advanced|expert|valid|current|clearance|eligib(?:le|ility))\b/iu.test(req.sourceQuote));
}

const plural = token => /^[\p{L}]+$/u.test(token) && token.length >= 4 && !/(ss|us|is)$/u.test(token) && /s$/u.test(token) ? token.slice(0,-1) : token;
export function containsPhrase(haystack, needle) {
  const a = normalizeTerm(haystack).split(' ').filter(Boolean).map(plural);
  const b = normalizeTerm(needle).split(' ').filter(Boolean).map(plural);
  return b.length > 0 && a.some((_, i) => b.every((t, j) => a[i+j] === t));
}

export function skillEquivalent(a, b) {
  const left = canonicalizeSkill(a), right = canonicalizeSkill(b);
  return Boolean(left && right && (left === right || (
    !/[+#.]/u.test(left + right) && left.split(' ').map(plural).join(' ') === right.split(' ').map(plural).join(' ')
  )));
}
export function skillMention(text, term) {
  const canonical = canonicalizeSkill(term);
  if (!canonical) return false;
  // Short abbreviations in ordinary prose (Go, R, IT, JS etc.) may be
  // ambiguous; only explicit skill entries establish those.
  const aliases = Object.entries(SKILL_ALIASES).filter(([, v]) => canonicalizeSkill(v) === canonical).map(([k])=>k);
  // Distinct compound product names are not proof of the shorter skill.
  // Preserve explicit mentions elsewhere in the statement.
  const compounds=['sql server','microsoft sql server','react native','java script','javascript','amazon web services'];
  let context=normalizeTerm(text);
  for(const compound of compounds){
    const key=normalizeTerm(compound);
    if(canonicalizeSkill(compound)!==canonical && containsPhrase(key,canonical)){
      context=context.split(key).join(' ');
    }
  }
  return [term,canonical,...aliases].filter(k => normalizeTerm(k).length >= 3).some(k => containsPhrase(context, k));
}

export function buildSources(profile = {}) {
  const sources = [];
  const add = (sourceType, sourceId, sourceTitle, field, value, extra = {}) => {
    const text = clean(value);
    if (!text) return;
    sources.push({ sourceType, sourceId: String(sourceId), sourceTitle, field,
      evidenceId: String(sources.length + 1), text, ...extra });
  };
  for (const [category, values] of Object.entries(profile.skills || {})) {
    if (!SKILL_CATEGORIES.has(category)) continue;
    list(values).forEach((v,i) => add('skill', category, 'Profile skill', 'skills.'+category+'.'+i, v, {category, atomic: isAtomicSkill(v)}));
  }
  add('career_profile','summary','Professional summary','professionalSummary',profile.professionalSummary);
  for (const [section, type, titleField] of [['experience','experience','position'],['projects','project','name'],['education','education','qualification'],['certifications','certification','name'],['achievements','achievement','title']]) {
    list(profile[section]).forEach((row,i) => {
      if (!row || typeof row !== 'object') return;
      const id = row.id ?? section+'-'+i;
      const title = clean(row[titleField]) || type;
      const fields = type === 'experience' ? ['description','responsibilities','achievements','technologies'] :
        type === 'project' ? ['description','achievements','technologies','role'] :
        type === 'education' ? ['qualification','fieldOfStudy','description'] :
        type === 'certification' ? ['name','issuer'] : ['title','description'];
      for (const field of fields) {
        const value = row[field];
        const values = Array.isArray(value) ? value : [value];
        values.forEach((v,j)=>add(type,id,title,section+'.'+i+'.'+field+(Array.isArray(value)?'.'+j:''),v,{atomic:field==='technologies' && isAtomicSkill(v)}));
      }
    });
  }
  const uncertain=list(profile.skills?.uncertain);
  return sources.map(s=>s.atomic&&uncertain.some(term=>skillEquivalent(term,s.text))?{...s,atomic:false}:s);
}

export function categoryCompatible(source, requirementCategory) {
  const target = String(requirementCategory || '').replace(/^skills\./,'');
  if (target === 'humanLanguages') return source.sourceType === 'skill' && source.category === 'humanLanguages';
  if (source.category === 'humanLanguages') return false;
  if (target === 'languages' || target === 'queryLanguages') {
    if (source.category && ['languages','queryLanguages'].includes(source.category)) return source.category === target;
  }
  return true;
}

export function explicitSkillEvidence(profile, term, category = '') {
  if (list(profile?.skills?.uncertain).some(s=>skillEquivalent(s,term))) return [];
  return buildSources(profile).filter(s => s.atomic && categoryCompatible(s, category) && skillEquivalent(s.text, term));
}

export function contextualSkillEvidence(profile, term, category = '') {
  if (category === 'skills.humanLanguages' || normalizeTerm(term).length <= 2 || list(profile.skills?.uncertain).some(u=>skillEquivalent(u,term))) return [];
  return buildSources(profile).filter(s => !s.atomic && ['experience','project','career_profile','achievement'].includes(s.sourceType) &&
    !isCautiousContext(s.text) && skillMention(s.text, term) &&
    // A relevant action must occur just before the exact capability. Do
    // not treat an arbitrary mention anywhere in a long paragraph as proof.
    s.text.split(/[;!?\n]|\.\s+/u).some(clause => {
      const normalized=normalizeTerm(clause);
      const action=/\b(?:used|using|with|in|developed|built|created|implemented|operated|performed|managed|maintained|delivered|designed|prepared|provided|conducted|processed|repaired|installed|trained|taught|handled|served|administered|analysed|analyzed|tested|wrote|produced|coordinated|supported|worked)\b/gu;
      // Only an explicit activity, not a preposition on its own.
      if (!/\b(?:used|using|developed|built|created|implemented|operated|performed|managed|maintained|delivered|designed|prepared|provided|conducted|processed|repaired|installed|trained|taught|handled|served|administered|analysed|analyzed|tested|wrote|produced|coordinated|supported|worked)\b/iu.test(clause)) return false;
      for (const match of normalized.matchAll(action)) {
        const tail=normalized.slice(match.index+match[0].length).trim().split(' ').slice(0,7).join(' ');
        if (skillMention(tail,term)) return true;
      }
      return false;
    }));
}

export function sourceEvidence(s) {
  const {sourceType,sourceId,sourceTitle,field,evidenceId,text} = s;
  return {sourceType,sourceId,sourceTitle,field,evidenceId,text};
}
