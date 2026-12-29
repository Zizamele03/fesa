import { canonicalizeSkill, normalizeTerm } from './aliasMap.js';
import { classifyRelationship } from './relatedTechnologies.js';
import { list, clean, textKey, containsPhrase, explicitSkillEvidence, contextualSkillEvidence, buildSources, sourceEvidence, isAtomicSkill, isCautiousContext, categoryCompatible, skillEquivalent } from './evidenceModel.js';
import { requirementPlan } from './jobRequirements.js';
import { durationRequirement, documentedRoleMonths } from './experienceDuration.js';
import { requirementFacets, scopedEvidence, assessHumanLanguage, dedupeEvidence } from './requirementFacets.js';

export const MATCH_VERSION = 4;
const result = (req,status,relationship,score,evidence=[],explanation='') => ({
  ...req,status,relationship,score,evidence:dedupeEvidence(evidence),explanation,
});
const missing = req => result(req,'missing','MISSING',0,[],'No direct supporting information found in your Career Profile.');
const uncertain = (req,evidence=[],explanation='The available information is insufficient to confirm this requirement.') => result(req,'unverified','UNVERIFIED',0,evidence,explanation);
const matched = (req,evidence,relationship='EXACT_MATCH',explanation='Direct support in your Career Profile.') => result(req,'matched',relationship,100,evidence,explanation);

function skillMatch(req,profile) {
  const direct=explicitSkillEvidence(profile,req.requirement,req.category);
  if (direct.length) return matched(req,direct.map(sourceEvidence),direct.some(s=>normalizeTerm(s.text)===normalizeTerm(req.requirement))?'EXACT_MATCH':'ALIAS_MATCH');
  const context=contextualSkillEvidence(profile,req.requirement,req.category);
  if (context.length && isAtomicSkill(req.requirement)) return matched(req,context.map(sourceEvidence),'STRONG_CONTEXT_MATCH','The capability is explicitly demonstrated in a profile activity.');
  const uncertainTerms=list(profile.skills?.uncertain).filter(s=>skillEquivalent(s,req.requirement));
  if (uncertainTerms.length) return uncertain(req,[],'This skill is in your uncertain profile section. Confirm its classification first.');
  const candidates=buildSources(profile).filter(s=>s.atomic && categoryCompatible(s,req.category));
  for (const relationship of ['TRANSFERABLE','RELATED_BUT_DIFFERENT']) {
    const related=candidates.filter(s=>classifyRelationship(canonicalizeSkill(s.text),canonicalizeSkill(req.requirement))===relationship);
    if (related.length) return result(req,'partial',relationship,0,related.map(sourceEvidence),'Related capability, not evidence that the requested skill is possessed. No confirmed-coverage credit.');
  }
  const ambiguous=buildSources(profile).filter(s=>!s.atomic && containsPhrase(s.text,req.requirement) && ['experience','project','career_profile','achievement','skill'].includes(s.sourceType) && categoryCompatible(s,req.category));
  if (ambiguous.length) return uncertain(req,ambiguous.map(sourceEvidence),'The term appears in your profile, but its context does not establish possession of the skill.');
  return missing(req);
}

const levelPatterns=[
  ['doctorate',/\b(?:doctorate|ph\.?d|dphil)\b/iu],
  ['master',/\b(?:master(?:’s|'s|s)?|m\.?sc|m\.?a\.?|mba)\b/iu],
  ['bachelor',/\b(?:bachelor(?:’s|'s|s)?|b\.?sc|b\.?a\.?|b\.?com|beng)\b/iu],
  ['associate',/\bassociate\b/iu],
  ['diploma',/\bdiploma\b/iu],
  ['highschool',/\b(?:high school|matric|national senior certificate)\b/iu],
];
function level(text) {return levelPatterns.find(([,p])=>p.test(text))?.[0] || '';}
const orderedLevels=['highschool','associate','bachelor','master','doctorate'];
function educationField(text) {
  const m=clean(text).match(/\b(?:in|of)\s+(.+?)(?:\s+(?:or higher|or equivalent|or related field|or similar|required|preferred)\b|[.;]|$)/iu);
  if (m) return m[1].trim();
  // "BSc Computer Science" and "Diploma Accounting"
  const p=levelPatterns.find(([,r])=>r.test(text))?.[1];
  return p ? clean(text).replace(p,'').replace(/^\s*(?:degree|in|of)\b/iu,'').replace(/\b(?:degree|or higher|or equivalent|required|preferred)\b/giu,'').trim() : '';
}
function eduMatch(req,profile) {
  const requirement=req.requirement;
  const requiredLevel=level(requirement);
  const field=educationField(requirement);
  const genericDegree=/^\s*(?:a\s+)?(?:university\s+)?degree(?:\s+in\s+.+)?\s*$/iu.test(requirement);
  const candidates=[];
  for (const [i,row] of list(profile.education).entries()) {
    const qualification=clean(row.qualification);
    if (!qualification) continue;
    const evidence={sourceType:'education',sourceId:String(row.id??'education-'+i),field:'education.'+i,sourceTitle:qualification,text:[qualification,clean(row.fieldOfStudy),clean(row.description)].filter(Boolean).join(' — ')};
    const recordLevel=level(qualification);
    const candidateField=clean(row.fieldOfStudy)||educationField(qualification);
    const exact=textKey(requirement)===textKey(qualification) || textKey(requirement)===textKey(qualification+' '+candidateField);
    const levelOk=requiredLevel && (recordLevel===requiredLevel || (/\bor higher\b/iu.test(requirement) && orderedLevels.includes(requiredLevel) && orderedLevels.indexOf(recordLevel)>orderedLevels.indexOf(requiredLevel)));
    const fieldOptions=field.split(/\s+or\s+/iu).map(clean).filter(Boolean);
    const fieldOk=!fieldOptions.length || fieldOptions.some(f=>textKey(f)===textKey(candidateField));
    const unfinished=/\b(?:in progress|pursuing|expected|incomplete|not completed|candidate|studying|pending)\b/iu.test(evidence.text);
    if ((exact || (levelOk && fieldOk) || (genericDegree && fieldOk && ['bachelor','master','doctorate'].includes(recordLevel))) && !unfinished) return matched(req,[evidence]);
    if (exact || levelOk || (fieldOptions.length && fieldOk)) candidates.push(evidence);
  }
  return candidates.length ? uncertain(req,candidates,'A relevant education entry exists, but completion, level or field equivalence is not established.') : missing(req);
}
function credentialMatch(req,profile) {
  const target=clean(req.requirement).replace(/^\s*(?:a |an )?(?:valid |current |active )?/iu,'').replace(/\s+(?:required|preferred)$/iu,'').trim();
  const evidence=[];
  for (const [i,row] of list(profile.certifications).entries()) {
    const name=clean(row.name);
    if (!name) continue;
    if (textKey(name) !== textKey(target) && textKey(name) !== textKey(req.requirement)) continue;
    evidence.push({sourceType:'certification',sourceId:String(row.id??'certifications-'+i),field:'certifications.'+i+'.name',sourceTitle:name,text:name+(row.date?' — '+row.date:'')});
  }
  if (!evidence.length) return missing(req);
  if (/\b(?:valid|current|active|unexpired|registration|registered|clearance)\b/iu.test(req.requirement) || req.category==='licence') return uncertain(req,evidence,'Credential is listed, but current validity or registration status is not independently established.');
  return matched(req,evidence);
}
function experienceMatch(req,profile) {
  const requirement=clean(req.requirement);
  const duration=durationRequirement(requirement);
  const roleTerm=requirement.replace(duration?.phrase||'\u0000','')
    .replace(/\b(?:at least|minimum(?: of)?|more than|over|required|preferred|relevant|previous|professional|work|working|experience|of|in|with|as|a|an|the)\b/giu,' ')
    .replace(/[^\p{L}\p{N}+#.]+/gu,' ').trim().replace(/\s+/g,' ');
  const relevant=[];
  const evidence=[];
  if(duration && !/\b(?:full[- ]time|post[- ]qualification|paid|recent|within|senior|management level|more than|over|professional)\b/iu.test(requirement)) {
    const scope = (text, parsed)=>normalizeTerm(text.replace(parsed.phrase,'').replace(/\b(?:minimum(?: of)?|at least|of|experience|in|as|with|a|an|the|required|preferred)\b/giu,' '));
    const desired=scope(requirement,duration);
    for(const source of buildSources(profile).filter(s=>['career_profile','experience'].includes(s.sourceType))) {
      if(isCautiousContext(source.text))continue;
      const stated=durationRequirement(source.text);
      if(!stated||stated.months<duration.months||scope(source.text,stated)!==desired)continue;
      return matched(req,[sourceEvidence(source)],'STRONG_CONTEXT_MATCH','The same duration and scope are explicitly stated in your Career Profile. This is user-provided, not independently verified.');
    }
  }
  for (const [i,row] of list(profile.experience).entries()) {
    const position=clean(row.position);
    if (!position && !clean(row.description)) continue;
    const lines=[row.description,...list(row.responsibilities),...list(row.achievements),...list(row.technologies)].filter(x=>clean(x)&&!isCautiousContext(x));
    const roleMatch=!roleTerm || textKey(position)===textKey(roleTerm) || (containsPhrase(position,roleTerm) && /\bas\b/iu.test(requirement));
    const actionMatch=roleTerm && (containsPhrase(position,roleTerm)||lines.some(line=>containsPhrase(line,roleTerm)));
    if (!roleMatch && !actionMatch) continue;
    const item={sourceType:'experience',sourceId:String(row.id??'experience-'+i),field:'experience.'+i,sourceTitle:position||'Experience',text:[position,row.company,row.startDate,row.current?'Present':row.endDate, ...lines.filter(l=>roleTerm&&containsPhrase(l,roleTerm)).slice(0,1)].filter(Boolean).join(' — ')};
    evidence.push(item);
    // Only role titles establish time in a relevant role; listing a technology
    // within a role does not establish use throughout that entire role.
    if (roleMatch && !/\b(?:part[- ]time|casual|contract hours)\b/iu.test([position,row.description].join(' '))) relevant.push(row);
  }
  if (!evidence.length) return missing(req);
  if (!duration) {
    const constrained=/\b(?:senior|expert|advanced|proficien(?:t|cy)|full[- ]time|post[- ]qualification|paid|recent|management level|professional)\b/iu.test(requirement);
    const activity=roleTerm&&contextualSkillEvidence(profile,roleTerm).filter(e=>e.sourceType==='experience');
    const inRole=roleTerm&&explicitSkillEvidence(profile,roleTerm).filter(e=>e.sourceType==='experience');
    if(!constrained && (relevant.length || activity?.length || inRole?.length))return matched(req,evidence,'STRONG_CONTEXT_MATCH','The requested role or activity is explicitly recorded; no duration inferred.');
    return uncertain(req,evidence,'Relevant experience is present; the exact responsibility, scope or level needs review.');
  }
  if (/\b(?:full[- ]time|post[- ]qualification|paid|recent|within|senior|management level|more than|over|professional)\b/iu.test(requirement)) return uncertain(req,evidence,'This duration has employment type, seniority or timing constraints not established by the available fields.');
  const measured=documentedRoleMonths(relevant);
  if (measured.months>=duration.months && relevant.length) return matched(req,evidence,'STRONG_CONTEXT_MATCH',`At least ${measured.months} documented non-overlapping months in relevant roles; not a claim of skill-specific tenure.`);
  return uncertain(req,evidence,`At least ${measured.months} documented relevant-role months; ${duration.months} requested. Missing dates, non-role-specific skills or ambiguous periods need review.`);
}

function singleMatch(req,profile) {
  if (req.category.startsWith('skills.')) return skillMatch(req,profile);
  if (req.category==='education') return eduMatch(req,profile);
  if (['certification','licence','qualification'].includes(req.category)) return credentialMatch(req,profile);
  if (req.category==='experience') return experienceMatch(req,profile);
  const evidence=buildSources(profile).filter(s=>s.sourceType==='project' && textKey(s.text)===textKey(req.requirement)).map(sourceEvidence);
  return evidence.length && req.category==='projects' ? matched(req,evidence) : uncertain(req,[],'This requirement needs structured information or your review.');
}
function evaluate(req,profile) {
  if(req.applicable===false)return uncertain({...req,attestable:false},[],'Extracted wording could not be located in the saved job posting. Excluded from coverage; re-analyze the original posting.');
  if (req.category === 'skills.humanLanguages') {
    const options=req.options||(/\s+or\s+/iu.test(req.requirement)?req.requirement.split(/\s+or\s+/iu).map(clean):null);
    if(options&&options.length>=2&&options.every(isAtomicSkill)&&!/(?:fluent|strong|spoken|written|advanced|proficien|native|conversational|basic)\b/iu.test(req.requirement)){
      const found=options.map(requirement=>({requirement,assessment:assessHumanLanguage({...req,requirement,options:undefined},profile)})).find(o=>o.assessment?.confirmed);
      if(found)return {...matched({...req,attestable:false},found.assessment.evidence,'STRONG_CONTEXT_MATCH','One explicitly stated human-language alternative is recorded.'),options,matchedAlternative:found.requirement};
    }
    const assessment=assessHumanLanguage(req,profile);
    if(assessment?.confirmed)return {...matched({...req,attestable:false},assessment.evidence,'STRONG_CONTEXT_MATCH','The requested language level and mode are explicitly recorded in the human-language section.'),facets:assessment.facets};
    if(assessment)return {...uncertain({...req,attestable:false},assessment.evidence,'The language is recorded, but requested proficiency or spoken/written mode is not established.'),facets:assessment.facets,languageFit:true};
    return uncertain({...req,attestable:false},[],'No unambiguous matching human-language entry. Review the language and proficiency fields in your Career Profile.');
  }
  // Keep alternatives together. Education field alternatives are handled
  // within the education matcher to avoid turning a field into a degree.
  if (req.category==='experience' && durationRequirement(req.requirement)) return experienceMatch(req,profile);
  if (req.category!=='education' && /\s+or\s+/iu.test(req.requirement) && !/\bor (?:equivalent|higher|similar|related)\b/iu.test(req.requirement)) {
    const parts=req.options || req.requirement.split(/\s+or\s+/iu).map(x=>x.replace(/^either\s+/iu,'').trim()).filter(Boolean);
    if (req.category.startsWith('skills.') && parts.length>=2 && parts.length<=12 && parts.every(isAtomicSkill)) {
      const options=parts.map(requirement=>singleMatch({...req,requirement},profile));
      const best=options.find(x=>x.status==='matched');
      if(best)return {...matched(req,best.evidence,best.relationship,'One explicitly stated alternative is supported.'),options:parts,matchedAlternative:best.requirement,attestable:false};
      const related=options.find(x=>x.relationship==='TRANSFERABLE')||options.find(x=>x.relationship==='RELATED_BUT_DIFFERENT');
      if(related)return {...result(req,'partial',related.relationship,0,related.evidence,'Related capability to one alternative; none is confirmed.'),options:parts,attestable:false};
      return {...uncertain(req,options.flatMap(x=>x.evidence),'None of the alternatives is directly confirmed.'),options:parts,attestable:false};
    }
    return uncertain({...req,attestable:false},[],'The alternative capabilities and shared conditions must be assessed together; the full scope is not confirmed.');
  }
  if (req.category.startsWith('skills.') && (!isAtomicSkill(req.requirement) || req.scopeBearing)) {
    // No unchecked promotion of compound or qualified skills from a checkbox.
    return uncertain({...req,attestable:false},[],'Compound, qualified or ambiguous skill wording needs review.');
  }
  return singleMatch(req,profile);
}

// The score is for the original requirement; facets are explanations only.
function scoreFit(item,profile) {
  const critical=item.importance==='required'&&(
    Boolean(durationRequirement(item.requirement))||/\b(?:years?|months?)\b/iu.test(item.requirement)||
    ['licence','certification','qualification','education'].includes(item.category)||
    /\b(?:production|real users|valid|current|registration|registered)\b/iu.test(item.requirement));
  const base={...item,critical,facets:item.facets||requirementFacets(item).map(f=>({...f,status:item.status==='matched'&&f.kind!=='context'&&(f.kind!=='alternative'||textKey(f.label)===textKey(item.matchedAlternative))?'supported component':'unverified',evidence:[]}))};
  if(item.applicable===false)return {...base,fitCredit:0,baseFitCredit:0};
  if(item.status==='matched')return {...base,fitCredit:100,baseFitCredit:100};
  if(['TRANSFERABLE','RELATED_BUT_DIFFERENT'].includes(item.relationship)){
    const credit=item.relationship==='TRANSFERABLE'?35:25;
    return {...base,fitCredit:credit,baseFitCredit:credit};
  }
  if(item.languageFit)return {...base,fitCredit:35,baseFitCredit:35};
  if(item.category==='experience'||item.scopeBearing&&item.category.startsWith('skills.')&&item.category!=='skills.humanLanguages'){
    const assessed=scopedEvidence(item,profile);
    // Experience entries for a known role can supply partial evidence even
    // if the required duration or seniority is not established. Never infer
    // time in a technology from a role's overall dates.
    if(assessed.hasEvidence||item.category==='experience'&&item.evidence.length>0){
      const activities=assessed.facets.filter(f=>f.kind==='activity'&&f.evidence.length);
      const uniqueActivitySources=new Set(activities.map(f=>textKey(f.evidence[0].text)));
      const credit=!critical&&activities.length>=2&&uniqueActivitySources.size>=2?50:35;
      return {...base,facets:assessed.facets,status:'partial',relationship:'PARTIAL_MATCH',fitCredit:credit,baseFitCredit:credit,attestable:false,
        evidence:dedupeEvidence([...item.evidence,...assessed.evidence]),
        explanation:'Some relevant capability or activity is documented, but the full requirement and its conditions are not confirmed.'+(item.status==='unverified'?' '+item.explanation:'')};
    }
  }
  return {...base,fitCredit:0,baseFitCredit:0};
}

const avg = (items,field='score') => items.length ? Math.round(items.reduce((sum,r)=>sum+(r[field]??0),0)/items.length) : null;
const weighted=(required,preferred)=>required===null?preferred:preferred===null?required:Math.round(required*0.8+preferred*0.2);
export function confirmedLabels(items) {
  return list(items).filter(r=>r.status==='matched'&&r.applicable!==false).map(r=>r.matchedAlternative||r.requirement);
}
export function summarizeMatch(requirements, extra={}) {
  const applicable=requirements.filter(r=>r.applicable!==false);
  const required=applicable.filter(r=>r.importance==='required');
  const preferred=applicable.filter(r=>r.importance==='preferred');
  const requiredScore=avg(required),preferredScore=avg(preferred);
  const overallScore=weighted(requiredScore,preferredScore);
  const fitScore=weighted(avg(required,'fitCredit'),avg(preferred,'fitCredit'));
  const baseFitScore=weighted(avg(required,'baseFitCredit'),avg(preferred,'baseFitCredit'));
  const breakdown={};
  for (const cat of ['skills','education','experience','qualification','certification','licence','projects','other']) {
    const score=avg(applicable.filter(r=>r.category===cat || r.category.startsWith(cat+'.')));
    if (score!==null) breakdown[cat]=score;
  }
  const related=r=>['RELATED_BUT_DIFFERENT','TRANSFERABLE'].includes(r.relationship);
  return {...extra,schemaVersion:MATCH_VERSION,overallScore,fitScore,baseFitScore,requiredScore,preferredScore,breakdown,requirements,
    strongMatches:requirements.filter(r=>r.status==='matched').slice(0,8),
    missingRequirements:required.filter(r=>r.status!=='matched'),
    partialMatches:requirements.filter(r=>r.status!=='matched'&&r.applicable!==false&&r.fitCredit>0),
    relatedOrTransferable:requirements.filter(r=>related(r)||r.aiSuggestion||r.status!=='matched'&&r.fitCredit>0),
    unverifiedRequirements:requirements.filter(r=>r.status==='unverified'),
    confirmedCount:applicable.filter(r=>r.status==='matched').length, applicableCount:applicable.length, excludedCount:requirements.length-applicable.length,
    requiredCount:required.length,requiredConfirmed:required.filter(r=>r.status==='matched').length,
    criticalGaps:required.filter(r=>r.critical&&r.status!=='matched'),
    scoringMethod:'AI cannot change confirmed coverage. Required 80%, preferred 20% when both exist. Fit uses the strongest bounded direct, partial, related or reviewed semantic evidence per requirement; scores are not hiring probabilities.',
  };
}
export function computeMatch(profile,jobAnalysis,originalPosting) {
  if (!profile || typeof profile!=='object' || !jobAnalysis || typeof jobAnalysis!=='object') throw new Error('Career Profile and Job Analysis are required.');
  const {requirements,mode,manualConditions,normalizationVersion}=requirementPlan(jobAnalysis,originalPosting);
  return summarizeMatch(requirements.map(r=>scoreFit(evaluate(r,profile),profile)),{normalizationMode:mode,manualConditions,normalizationVersion});
}
export const MATCH_RELATIONSHIPS=Object.freeze(Object.fromEntries(['EXACT_MATCH','ALIAS_MATCH','STRONG_CONTEXT_MATCH','PARTIAL_MATCH','TRANSFERABLE','RELATED_BUT_DIFFERENT','SEMANTIC_RELATED','MISSING','UNVERIFIED'].map(k=>[k,k])));
