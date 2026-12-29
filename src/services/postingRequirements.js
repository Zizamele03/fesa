// Source-led normalization. This is intentionally a conservative parser,
// not a general natural-language interpreter. It never uses profile data.
import { clean, textKey, sourceContains, isAtomicSkill } from './evidenceModel.js';

export const REQUIREMENT_NORMALIZATION_VERSION = 1;
const requiredHeaders = /^(?:(?:minimum|basic|required|essential|mandatory|core|key|candidate|job|role|technical|professional|educational)\s+)*(?:requirements|qualifications|skills|experience|education|criteria|competencies|credentials)(?:\s+(?:and|&)\s+(?:requirements|qualifications|skills|experience|education|competencies))?$|^(?:what you (?:bring|need|will need|should have|must have|have)|what you'll need|what we(?:'re| are) looking for|who you are|about you|your (?:profile|background|qualifications|skills|experience)|must[ -]haves?|required|essential)$/iu;
const preferredHeaders = /^(?:preferred|desirable|desired|optional|bonus|advantageous)(?:\s+(?:requirements|qualifications|skills|experience|criteria|competencies))?$|^(?:nice[ -]to[ -]haves?|preferred|a plus|added advantages?|beneficial)$/iu;
const stopHeaders = /^(?:about(?: the)?(?: job| role| company| us)?|overview|(?:key |main |job |role )?responsibilities|duties|(?:what|how) you will (?:do|build|work|contribute)|what we offer|why work (?:here|with us|for us)|(?:our )?culture|day to day|a day in the life|the team|the opportunity|benefits(?: and perks)?|perks|compensation|salary|location|employment(?: type)?|how to apply|application process|equal opportunity|not a fit if|who should apply|why join us|working conditions|additional information)$/iu;
const bulletPattern = /^\s*(?:[-*+•●▪◦‣–—]\s+|\d+[.)]\s+)/u;
const injection = /\b(?:ignore (?:all |the )?(?:previous|prior|above) instructions|reveal (?:the |your )?system prompt|output (?:only )?json|override (?:the |your )?(?:system|instructions))\b/iu;
export const cleanPostingText = value => clean(value).normalize('NFKC')
  .replace(/\r\n?/g,'\n').replace(/[‘’]/gu,"'").replace(/[“”]/gu,'"')
  .replace(/\*\*|__/gu,'').replace(/^\s*#{1,6}\s+/gmu,'')
  .replace(/\u00ad/gu,'').replace(/\u00a0/gu,' ');
export const postingContains = (raw, quote) => sourceContains(cleanPostingText(raw),cleanPostingText(quote));

function heading(value) {
  const name = value.replace(/[:.]+$/u,'').trim();
  if(preferredHeaders.test(name))return 'preferred';
  if(requiredHeaders.test(name))return 'required';
  if(stopHeaders.test(name))return 'stop';
  return '';
}
export function priorityOf(text, fallback='required') {
  if (/\b(?:not required|no .{0,60} required|no (?:prior )?experience necessary)\b/iu.test(text)) return 'none';
  if (/\b(?:preferred|desirable|nice to have|advantage(?:ous)?|a plus|beneficial|optional)\b/iu.test(text) && !/\b(?:must|required|essential|mandatory)\b/iu.test(text)) return 'preferred';
  if (/\b(?:must|required|essential|mandatory)\b/iu.test(text)) return 'required';
  return fallback === 'preferred' ? 'preferred' : 'required';
}
const availability = /\b(?:only job|exclusiv(?:e|ity)|keep (?:them|other (?:jobs|clients)) alongside|work authori[sz]ation|right to work|eligible to work|visa sponsorship|must (?:live|reside|be based|relocate|be willing to travel)|availability|available to (?:work|start)|(?:full|part)[ -]time (?:availability|seat|job|position))\b/iu;
const sensitiveCondition = /\b(?:citizenship|nationality|age|gender|religion|disability|criminal record|background check)\b/iu;
export const isManualCondition = text => availability.test(text) || sensitiveCondition.test(text);
export const isScopeBearing = text => /\b(?:years?|months?|at least|minimum|production|real users|hands[ -]on|proven|demonstrated|experience|expert(?:ise)?|advanced|proficien(?:t|cy)|fluen(?:t|cy)|strong|spoken|written|certif(?:ied|ication|icate)|licen[cs]e|degree|diploma|registration|registered|qualification|valid|current|ability to|knowledge of|familiarity with|must|no|not|without|either|one of|all of|within|or equivalent|or related|and\/or)\b/iu.test(text);

function candidateRows(raw) {
  const rows=[]; let section='', current=null;
  const flush=()=>{if(current&&section)rows.push({...current,importance:section});current=null;};
  for(const original of String(raw||'').replace(/\r\n?/g,'\n').split('\n')){
    const line=cleanPostingText(original).trim().replace(/\\$/u,'').trim();
    if(!line){flush();continue;}
    const bulleted=bulletPattern.test(line);
    const text=line.replace(bulletPattern,'').trim();
    const inline=text.match(/^([^:]{1,70}):\s+(.+)$/u);
    const type=heading(text) || (inline&&heading(inline[1]));
    if(!bulleted&&type){
      flush();section=type==='stop'?'':type;
      if(section&&inline&&heading(inline[1]))current={text:inline[2],sourceQuote:inline[2]};
      continue;
    }
    // Stop at unknown explicit headings; avoid accidentally including perks.
    if(!bulleted&&(/^(?:\s*#{1,6}\s+|\s*\*\*[^*]+\*\*\s*$)/u.test(original)||(/^[^:]{1,65}:$/u.test(text)&&!/^\d/u.test(text)))){
      flush();section='';continue;
    }
    if(!section)continue;
    if(bulleted){flush();current={text,sourceQuote:text,bullet:true};continue;}
    if(current && (current.bullet||/^\s{2,}\S/u.test(original))){
      current.text+=' '+text;current.sourceQuote+=' '+text;
    }else{flush();current={text,sourceQuote:text};}
  }
  flush();return rows.map(({text,sourceQuote,importance})=>({text,sourceQuote,importance}));
}

export function sourceRequirementRows(raw) {
  return candidateRows(raw).filter(r=>r.text.length<=1200&&!injection.test(r.text))
    .map(r=>({...r,importance:priorityOf(r.text,r.importance)})).filter(r=>r.importance!=='none');
}

// Only split unambiguous short lists; preserve shared qualifiers, mixed
// AND/OR, slash alternatives, levels, dates, credentials and prose verbatim.
export function simpleList(text) {
  const value=clean(text).replace(/[.;]$/u,'');
  if(isScopeBearing(value)||isManualCondition(value)||/[():;!?/]/u.test(value))return null;
  const and=/\s+and\s+|,\s*/iu.test(value),or=/\s+or\s+/iu.test(value);
  if(and&&or)return null;
  const parts=value.split(or?/\s+or\s+/iu:/,\s*(?:and\s+)?|\s+and\s+/iu).map(clean).filter(Boolean);
  if(parts.length<2||parts.length>12||!parts.every(p=>isAtomicSkill(p)&&p.split(/\s+/u).length<=6&&!/\b(?:build|built|building|manage|managing|deliver|delivering|ensure|ensuring|work|working|have|having|perform|performing|use|using|develop|developing|supporting|responsible|including|such as|with)\b/iu.test(p)))return null;
  // Mixed punctuation may also mean "A, B or C"; leave ambiguous.
  return {operator:or?'or':'and',parts};
}

// Expand a grounded fragment to its enclosing sentence/line. If several
// different clauses could be the source, do not guess which scope applies.
export function enclosingJobClause(raw, quote) {
  if(!postingContains(raw,quote))return '';
  const clauses=cleanPostingText(raw).split(/\n+/u)
    .flatMap(line=>line.replace(bulletPattern,'').split(/(?<=[.!?])\s+(?=[A-Z])/u))
    .map(clean).filter(Boolean);
  const candidates=[...new Map(clauses.filter(c=>postingContains(c,quote)).map(c=>[textKey(c),c])).values()];
  if(candidates.length===1)return candidates[0];
  return '';
}

export function manualPostingConditions(raw, sectionRows=[]) {
  // Do not score logistical requirements, eligibility or protected attributes.
  // Keep literal sentences visible so that the user can review them separately.
  const lines=[]; let disqualifiers=false;
  for(const line of cleanPostingText(raw).split(/\n+/u)){
    const text=line.replace(bulletPattern,'').trim();
    if(/^not a fit if[:.]?$/iu.test(text)){disqualifiers=true;continue;}
    if(!bulletPattern.test(line)&&heading(text)){disqualifiers=false;continue;}
    for(const sentence of text.split(/(?<=[.!?])\s+(?=[A-Z])/u))lines.push({sentence,disqualifiers});
  }
  const seen=new Set();
  return lines.filter(({sentence:s,disqualifiers})=>s.length<=1000&&(disqualifiers||isManualCondition(s)||(!sectionRows.some(r=>postingContains(r.sourceQuote,s)||postingContains(s,r.sourceQuote))&& /\b(?:must have|must be|must possess|we require|mandatory|only consider|not a fit if|at least|minimum of)\b/iu.test(s)))&&!injection.test(s)).map(({sentence})=>sentence).filter(s=>{
    const key=textKey(s).replace(/[.!?]+$/u,'');
    // Only collapse narrowly equivalent exclusivity statements, not other
    // conditions with distinct duration, contractual or eligibility scope.
    const exclusive=/^(?:(?:this is )?a )?full[- ]time(?: seat| job| position)?(?:,| and)?\s*(?:(?:it )?(?:has to be|must be) )?your only job$/iu.test(key);
    const dedupeKey=exclusive?'full-time-only-job':key;
    if(seen.has(dedupeKey))return false;seen.add(dedupeKey);return true;
  }).slice(0,30);
}
export function cacheJobKey({company,title,jobDescription}) {
  // Preserve wording, case, qualifiers, order and line boundaries. Only
  // trim outer whitespace and normalize newline encoding.
  return JSON.stringify([clean(company),clean(title),clean(jobDescription).replace(/\r\n?/g,'\n')]);
}
export function findReusableJobAnalysis(records,fields) {
  const key=cacheJobKey(fields);
  return (Array.isArray(records)?records:[]).find(r=>
    r.jobAnalysis?.requirementNormalizationVersion===REQUIREMENT_NORMALIZATION_VERSION &&
    cacheJobKey({company:r.company,title:r.jobTitle,jobDescription:r.jobDescription})===key
  )?.jobAnalysis || null;
}
