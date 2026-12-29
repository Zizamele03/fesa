import { clean, list, textKey, isAtomicSkill, SKILL_CATEGORIES } from './evidenceModel.js';
import { canonicalizeSkill } from './aliasMap.js';
import { sourceRequirementRows, postingContains, priorityOf, simpleList, isManualCondition, isScopeBearing, manualPostingConditions, enclosingJobClause, REQUIREMENT_NORMALIZATION_VERSION } from './postingRequirements.js';

const types = new Set(['education','experience','qualification','certification','licence','other','projects']);
export function classifyRequirement(text, declared = 'other') {
  if (/\b(?:licen[cs]e|licen[cs]ed|registration|registered|clearance|work authori[sz]ation)\b/iu.test(text)) return 'licence';
  if (/\b(?:certification|certificate|certified|credential)\b/iu.test(text) && declared !== 'education') return 'certification';
  if (/\b(?:years?|months?|full[- ]time|part[- ]time|experience (?:with|in|as|of)|production (?:software|systems?)|(?:built|shipped|delivered|worked|managed) .+|hands[ -]on|real users|at least one)\b/iu.test(text)) return 'experience';
  if (/\b(?:degree|diploma|bachelor|master|doctorate|ph\.?d|b\.?sc|m\.?sc|matric|high school|qualification)\b/iu.test(text)) return 'education';
  if (/\b(?:spoken|written|fluent|fluency|native|conversational)\b/iu.test(text)&&/\b(?:language|english|afrikaans|isizulu|spanish|french|german|mandarin|arabic|portuguese)\b/iu.test(text)) return 'skills.humanLanguages';
  if(['other','skills.technical'].includes(declared)&&/^(?:(?:good|strong|excellent|fluent|native|advanced|conversational|basic)\s+(?:in\s+)?)?(?:english|afrikaans|isizulu|isixhosa|zulu|xhosa|sesotho|setswana|spanish|french|german|mandarin|arabic|portuguese|tshivenda|sitsonga|swahili)$/iu.test(text))return 'skills.humanLanguages';
  // A named spoken/written language can be recognized from explicit wording
  // without enumerating all languages. Generic communication/reporting alone
  // stays a contextual skill, not a human-language name.
  if(/\b(?:spoken|written|oral|verbal)\s+[\p{L}][\p{L} -]{1,60}(?:[.;]|$)/iu.test(text)&&
    !/\b(?:communication|documentation|reporting|reports?|instructions?|correspondence)\b/iu.test(text)&&
    !/\b(?:code|programming|query)\b/iu.test(text))return 'skills.humanLanguages';
  if (declared.startsWith('skills.')) return SKILL_CATEGORIES.has(declared.slice(7)) ? declared : 'other';
  return types.has(declared) ? declared : 'other';
}

export function requirementPlan(job, originalPosting='') {
  const collected=new Map();
  const sourceRows=sourceRequirementRows(originalPosting);
  const hasPosting=Boolean(clean(originalPosting));
  const manual=manualPostingConditions(originalPosting,sourceRows);
  function add(text, declared, priority, sourceQuote='', extra={}) {
    text=clean(text).replace(/[.;]$/u,'');
    if(!text||/\b(?:ignore (?:all |the )?(?:previous|prior|above) instructions|reveal (?:the |your )?system prompt|output (?:only )?json)\b/iu.test(text))return;
    const quote=clean(sourceQuote);
    const importance=priorityOf(quote||text,priority);
    if(importance==='none')return;
    if(isManualCondition(text)){
      if(hasPosting&&postingContains(originalPosting,quote||text)&&!manual.some(m=>textKey(m)===textKey(quote||text)))manual.push(quote||text);
      if(hasPosting)return;
    }
    const category=classifyRequirement(text,declared);
    const skill=category.startsWith('skills.');
    const key=(skill?(category==='skills.humanLanguages'?'human:':'skill:'):['qualification','certification','licence'].includes(category)?'credential:':category+':')+(skill?canonicalizeSkill(text):textKey(text));
    const applicable=!hasPosting||postingContains(originalPosting,quote||text);
    const record={requirement:text,category,importance,sourceQuote:quote,applicable,
      attestable:skill&&isAtomicSkill(text)&&!isScopeBearing(quote||text)&&!extra.options,
      ...extra};
    const previous=collected.get(key);
    if(!previous||(!previous.applicable&&applicable)||(previous.importance==='preferred'&&importance==='required'&&applicable===previous.applicable))collected.set(key,record);
    else if(previous.category==='qualification'&&['certification','licence'].includes(category))collected.set(key,{...record,importance:previous.importance});
  }
  function addSourceRow(row,declared='other') {
    const quote=row.sourceQuote||row.text;
    // Canonical full source wording, not the AI's shortened interpretation.
    const text=row.text.replace(/^(?:required|preferred|essential|desirable|optional|nice to have)\s*:\s*/iu,'').replace(/^(?:must have|must possess|knowledge of|familiarity with)\s+(?=\S)/iu,'').replace(/\s*\((?:preferred|required|desirable|optional)\)\s*$/iu,'').replace(/[.;]$/u,'').trim();
    const category=classifyRequirement(text,declared);
    const group=simpleList(text);
    if(group&&['other','skills.technical','skills.tools','skills.languages','skills.soft','skills.frameworks','skills.databases','skills.queryLanguages','skills.cloudTechnologies','skills.humanLanguages'].includes(category)){
      if(group.operator==='or'){
        add(text,group.parts.every(part=>classifyRequirement(part,category)==='skills.humanLanguages')?'skills.humanLanguages':category==='other'?'skills.technical':category,row.importance,quote,{options:group.parts,attestable:false});
      }else{
        for(const part of group.parts)add(part,classifyRequirement(part,category==='other'?'skills.technical':category),row.importance,quote,{sourceGroup:text,attestable:true});
      }
      return;
    }
    const namedSkill=isAtomicSkill(text)&&!isScopeBearing(text)&&text.split(/\s+/u).length<=7&&!/\b(?:build|built|building|manage|managing|deliver|delivering|ensure|work|working|have|perform|use|using|develop|developing|responsible|including|such as|with)\b/iu.test(text);
    add(text,namedSkill&&category==='other'?'skills.technical':category,row.importance,quote,{scopeBearing:isScopeBearing(text)||category.startsWith('skills.')&&!namedSkill,attestable:namedSkill&&(category==='other'||category.startsWith('skills.'))});
  }
  if(sourceRows.length){
    // Scoring independent of provider wording/category/count where explicit
    // qualification sections exist. AI-only items outside these sections
    // remain reviewable in the original posting, not extra scored clauses.
    for(const row of sourceRows)addSourceRow(row);
    return {requirements:[...collected.values()],mode:'source-sections',manualConditions:manual,normalizationVersion:REQUIREMENT_NORMALIZATION_VERSION};
  }
  if(Array.isArray(job.requirements)&&job.requirements.length){
    for(const r of job.requirements){
      if(!r||!clean(r.sourceQuote))continue;
      if(hasPosting&&postingContains(originalPosting,r.sourceQuote)){
        const full=enclosingJobClause(originalPosting,r.sourceQuote);
        // Multiple occurrences or a multi-line ambiguous fragment must not
        // become a standalone candidate capability or scoring opportunity.
        if(full) addSourceRow({text:full,sourceQuote:full,importance:r.importance},clean(r.category)||'other');
        else if(!manual.includes(r.sourceQuote))manual.push(r.sourceQuote);
      }else if(hasPosting){
        add(r.text,clean(r.category)||'other',r.importance,r.sourceQuote);
      }else if(textKey(r.sourceQuote).includes(textKey(r.text))){
        add(r.text,clean(r.category)||'other',r.importance,r.sourceQuote);
      }
    }
  }else{
    for(const [importance,groups] of [['required',job.requiredSkills],['preferred',job.preferredSkills]]){
      for(const [key,values] of Object.entries(groups||{}))list(values).forEach(v=>add(v,'skills.'+key,importance));
    }
    for(const [key,cat,importance] of [
      ['educationRequirements','education','required'],['experienceRequirements','experience','required'],
      ['requiredQualifications','qualification','required'],['preferredQualifications','qualification','preferred'],
      ['certifications','certification','required'],['licences','licence','required'],['projectRequirements','projects','preferred'],
    ])list(job[key]).forEach(v=>add(v,cat,importance));
  }
  return {requirements:[...collected.values()],mode:hasPosting?'grounded-extraction':'legacy',manualConditions:manual,normalizationVersion:REQUIREMENT_NORMALIZATION_VERSION};
}
export function collectRequirements(job,originalPosting=''){return requirementPlan(job,originalPosting).requirements;}
