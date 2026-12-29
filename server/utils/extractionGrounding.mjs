import { buildSources, clean, list, textKey, isCautiousContext, sourceContains } from '../../src/services/evidenceModel.js';

import { postingContains, REQUIREMENT_NORMALIZATION_VERSION } from '../../src/services/postingRequirements.js';

export { sourceContains };

// Only extracted fields are passed here. User-edited/imported profiles are
// not rewritten. Catch model-added strings before they become reusable facts.
export function groundProfile(profile,raw) {
  let removed=0,review=0;
  const filter = value => {
    if (!clean(value)) return '';
    if (sourceContains(raw,value)) return value;
    removed++; return '';
  };
  const fields=(row)=>Object.fromEntries(Object.entries(row).map(([k,v])=>[
    k,Array.isArray(v)?v.map(filter).filter(Boolean):typeof v==='string'?filter(v):v,
  ]));
  const next={...profile,personal:fields(profile.personal),professionalSummary:filter(profile.professionalSummary)};
  for (const section of ['education','experience','projects','certifications','achievements','references']) {
    next[section]=list(profile[section]).map(fields).filter(row=>Object.values(row).some(v=>typeof v==='string'&&v.trim()||Array.isArray(v)&&v.length));
  }
  next.experience=next.experience.map(row=>({...row,current:row.current===true && /\b(?:present|current|ongoing|to date)\b/iu.test(row.endDate)}));
  const groups=Object.fromEntries(Object.entries(profile.skills).map(([key,values])=>[key,list(values).map(filter).filter(Boolean)]));
  const uncertain=new Map(list(groups.uncertain).map(v=>[textKey(v),v]));
  const groupsFor=new Map();
  for (const [key,values] of Object.entries(groups)) {
    if (key==='uncertain') continue;
    for (const value of values) {
      const term=textKey(value);
      if (!groupsFor.has(term)) groupsFor.set(term,new Set());
      groupsFor.get(term).add(key);
    }
  }
  // A handful of especially common category contradictions is a safety net,
  // not a closed classification dictionary. Unknown terms use AI/context;
  // conflicting categories or uncertain context are routed to user review.
  const humanExamples=/^(?:english|afrikaans|isizulu|zulu|isixhosa|xhosa|sesotho|setswana|french|spanish|german|arabic|mandarin|portuguese|sign language|hindi|kiswahili|swahili)$/iu;
  const codeExamples=/^(?:javascript|typescript|python|java|c\+\+|c#|sql|php|rust|cobol|kotlin|swift|html|css)$/iu;
  for (const [key,values] of Object.entries(groups)) {
    if (key==='uncertain') continue;
    groups[key]=values.filter(value=>{
      const groupSet=groupsFor.get(textKey(value));
      const cross=groupSet.has('humanLanguages') && groupSet.size>1;
      const wrong=(key==='humanLanguages'&&codeExamples.test(value)) || (['languages','queryLanguages'].includes(key)&&humanExamples.test(value));
      const lines=String(raw).split(/[\n\r]+/u).filter(line=>sourceContains(line,value));
      const ambiguous=lines.length>0 && lines.every(isCautiousContext);
      if (uncertain.has(textKey(value))||cross||wrong||ambiguous) {uncertain.set(textKey(value),value);review++;return false;}
      return true;
    });
  }
  groups.uncertain=[...uncertain.values()];
  next.skills=groups;
  // Do not let an uncertain/negative label re-enter the explicit skill set
  // via a duplicated technology array from the model.
  for (const section of ['experience','projects']) for (const row of next[section]) row.technologies=list(row.technologies).filter(value=>{
    const lines=String(raw).split(/[\n\r]+/u).filter(line=>sourceContains(line,value));
    if (uncertain.has(textKey(value)) || (lines.length && lines.every(isCautiousContext))) {uncertain.set(textKey(value),value);review++;return false;}
    return true;
  });
  groups.uncertain=[...uncertain.values()];
  const hasFacts=next.personal.fullName||buildSources(next).length||next.references.length||next.education.length||next.experience.length;
  if (!hasFacts && !groups.uncertain.length) throw new Error('No source-supported profile fields were extracted.');
  return {...next,extractionWarnings:{removed,review}};
}

export function groundJobAnalysis(analysis,raw) {
  let removed=0;
  const filter=items=>list(items).filter(v=>{
    if (sourceContains(raw,v)) return true;
    removed++; return false;
  });
  const next={...analysis};
  for (const key of ['educationRequirements','experienceRequirements','requiredQualifications','preferredQualifications','certifications','licences','responsibilities','keywords']) next[key]=filter(analysis[key]);
  for (const key of ['requiredSkills','preferredSkills']) next[key]=Object.fromEntries(Object.entries(analysis[key]||{}).map(([k,v])=>[k,filter(v)]));
  next.requirements=list(analysis.requirements).filter(r=>{
    const ok=postingContains(raw,r.sourceQuote);
    if(!ok)removed++;
    return ok;
  }).map(r=>({...r,text:r.sourceQuote}));
  return {...next,requirementNormalizationVersion:REQUIREMENT_NORMALIZATION_VERSION,extractionWarnings:{removed}};

}
