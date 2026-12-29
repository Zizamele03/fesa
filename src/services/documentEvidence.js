import { buildSources, list, clean, exactExcerpt, textKey, sourceEvidence, isCautiousContext, containsPhrase, isDocumentSkill } from './evidenceModel.js';

export const TRUTH_LOCK_VERSION=2;
export const sentence = text=>clean(text).replace(/[.!?]+$/u,'')+'.';
export function profileStatementEvidence(profile,text) {
  return buildSources(profile).filter(s=>!s.atomic && exactExcerpt(text,s.text)).map(sourceEvidence);
}
export function recordLines(row, fields) {
  return [...new Set(fields.flatMap(f=>Array.isArray(row[f])?row[f]:[row[f]]).map(clean).filter(Boolean))];
}
export function findExactLine(lines,text) {
  return lines.find(line=>exactExcerpt(text,line));
}
function relevantScore(text,match) {
  return list(match?.requirements).filter(r=>r.status==='matched'&&r.applicable!==false&&containsPhrase(text,r.matchedAlternative||r.requirement)).length;
}
export function safeSummaryFacts(profile,match) {
  const sources=buildSources(profile);
  if(clean(profile.professionalSummary)) {
    const original=clean(profile.professionalSummary);
    const relevant=sources.filter(s=>s.atomic&&relevantScore(s.text,match)>0&&!containsPhrase(original,s.text));
    const selected=[...new Map(relevant.map(s=>[textKey(s.text),s])).values()].slice(0,3);
    return {text:selected.length?sentence(original)+' '+sentence('Relevant skills include '+selected.map(s=>s.text).join(', ')):original,
      evidence:[...sources.filter(s=>s.field==='professionalSummary').map(sourceEvidence),...selected.map(sourceEvidence)]};
  }
  const roles=list(profile.experience).map((r,i)=>({r,i})).filter(({r})=>clean(r.position)).sort((a,b)=>relevantScore(b.r.position,match)-relevantScore(a.r.position,match));
  const edu=list(profile.education).map((r,i)=>({r,i})).find(({r})=>clean(r.qualification));
  const skills=sources.filter(s=>s.sourceType==='skill'&&isDocumentSkill(s,profile)).sort((a,b)=>relevantScore(b.text,match)-relevantScore(a.text,match));
  const lines=[],evidence=[];
  if(roles.length) {
    const {r,i}=roles[0];const value=[r.position,r.company?'at '+r.company:''].filter(Boolean).join(' ');
    lines.push(sentence('Career background includes '+value));
    evidence.push({sourceType:'experience',sourceId:String(r.id??'experience-'+i),field:'experience.'+i,text:value});
  }
  if(edu) {
    const {r,i}=edu;const value=[r.qualification,r.fieldOfStudy,r.institution].filter(Boolean).join(' — ');
    lines.push(sentence('Education: '+value));
    evidence.push({sourceType:'education',sourceId:String(r.id??'education-'+i),field:'education.'+i,text:value});
  }
  if(skills.length) {
    const selected=[...new Map(skills.map(s=>[textKey(s.text),s])).values()].slice(0,5);
    lines.push(sentence('Skills include '+selected.map(s=>s.text).join(', ')));
    evidence.push(...selected.map(sourceEvidence));
  }
  if(!lines.length) {
    for(const [section,field,label] of [['projects','name','Projects include '],['certifications','name','Credentials listed: ']]) {
      const index=list(profile[section]).findIndex(r=>clean(r[field]));
      if(index<0)continue;
      const row=profile[section][index];
      lines.push(sentence(label+row[field]));
      evidence.push({sourceType:section==='projects'?'project':'certification',sourceId:String(row.id??section+'-'+index),field:section+'.'+index+'.'+field,text:row[field]});
    }
  }
  return {text:lines.join(' '),evidence};
}
export function safeSummary(profile,match) {return safeSummaryFacts(profile,match).text;}

// These are deliberately limited, fact-preserving sentence forms. The AI's
// creative choice is which source-supported statements to include and order,
// not adding new facts or moving work across employers.
export function coverLetterFacts(profile,match) {
  const facts=[];
  const add=(text,sources)=>{if(clean(text)&&!facts.some(f=>f.text===text))facts.push({text,evidence:sources});};
  const sources=buildSources(profile);
  for(const [i,row] of list(profile.experience).entries()){
    const label=[clean(row.position),clean(row.company)?'at '+clean(row.company):''].filter(Boolean).join(' ');
    if(!label)continue;
    add(sentence('My career background includes a role as '+label),[{sourceType:'experience',sourceId:String(row.id??'experience-'+i),field:'experience.'+i,text:label}]);
    for(const s of sources.filter(s=>s.field.startsWith('experience.'+i+'.') && !s.atomic && /\.(?:description|responsibilities|achievements)(?:\.|$)/u.test(s.field))){
      if(isCautiousContext(s.text))continue; // avoid transforming qualifications/negation into stronger language
      const action=/^(?:developed|built|created|implemented|operated|performed|managed|maintained|delivered|designed|prepared|provided|conducted|processed|repaired|installed|trained|taught|handled|served|administered|analysed|analyzed|tested|wrote|produced|coordinated|supported|worked|reduced|increased|used)\b/iu.test(s.text);
      if(action) add(sentence('In my role as '+label+', I '+s.text[0].toLowerCase()+s.text.slice(1)),[sourceEvidence(s)]);
      // Original statement remains intact when not an action-verb bullet.
      else add(sentence('My work as '+label+' included: '+s.text),[sourceEvidence(s)]);
    }
  }
  for(const [i,row] of list(profile.education).entries()){
    if(!clean(row.qualification))continue;
    const label=[row.qualification,row.fieldOfStudy,row.institution].map(clean).filter(Boolean).join(' — ');
    add(sentence('My educational background includes '+label),[{sourceType:'education',sourceId:String(row.id??'education-'+i),field:'education.'+i,text:label}]);
  }
  for(const [i,row] of list(profile.projects).entries()){
    if(!clean(row.name))continue;
    add(sentence('My project portfolio includes '+row.name),[{sourceType:'project',sourceId:String(row.id??'projects-'+i),field:'projects.'+i+'.name',text:row.name}]);
    const projectSource=sources.find(s=>s.field==='projects.'+i+'.description');
    if(projectSource&&!isCautiousContext(projectSource.text))add(sentence('The project '+row.name+' is described in my profile as follows: '+projectSource.text),[sourceEvidence(projectSource)]);
  }
  for(const [i,row] of list(profile.certifications).entries()){
    if(!clean(row.name))continue;
    add(sentence('My credentials listed in my profile include '+row.name+(row.issuer?' from '+row.issuer:'')),[{sourceType:'certification',sourceId:String(row.id??'certifications-'+i),field:'certifications.'+i,text:row.name}]);
  }
  const skills=sources.filter(s=>s.sourceType==='skill'&&isDocumentSkill(s,profile)).sort((a,b)=>relevantScore(b.text,match)-relevantScore(a.text,match));
  for(let i=0;i<Math.min(skills.length,15);i+=3){
    const chunk=skills.slice(i,i+3);
    add(sentence('My skills include '+chunk.map(s=>s.text).join(', ')),chunk.map(sourceEvidence));
  }
  if(clean(profile.professionalSummary))add(sentence('As described in my profile: '+profile.professionalSummary),sources.filter(s=>s.field==='professionalSummary').map(sourceEvidence));
  return facts.sort((a,b)=>relevantScore(b.text,match)-relevantScore(a.text,match));
}

export function letterShell({company,jobTitle,tone}={},name='') {
  const role=clean(jobTitle), employer=clean(company);
  const target=[role?'the '+role+' position':'the advertised position',employer?'at '+employer:''].filter(Boolean).join(' ');
  return {
    greeting:'Dear Hiring Manager,',
    opening:tone==='confident'?sentence('Please consider my application for '+target):tone==='conversational'?sentence('I would like to apply for '+target):sentence('I am writing to apply for '+target),
    closing:tone==='conversational'?'Thank you for your time. I would welcome the opportunity to discuss my application.':'Thank you for considering my application. I would welcome an opportunity to discuss how my background aligns with the role.',
    signoff:'Sincerely,'+(clean(name)?'\n'+clean(name):''),
  };
}

// Accept complete offered sentences (possibly grouped into a paragraph).
// Do not accept arbitrary substring or a paraphrase with changed meaning.
export function selectOfferedFacts(paragraph,facts) {
  let remaining=clean(paragraph).replace(/\s+/gu,' ');
  const selected=[];
  const sorted=[...facts].sort((a,b)=>b.text.length-a.text.length);
  while(remaining){
    const found=sorted.find(f=>remaining===f.text.replace(/\s+/gu,' ') || remaining.startsWith(f.text.replace(/\s+/gu,' ')+' '));
    if(!found)return [];
    selected.push(found);
    remaining=remaining.slice(found.text.replace(/\s+/gu,' ').length).trim();
  }
  return selected;
}

export function dedupeEvidence(items) {
  return [...new Map(items.map(item=>[item.field+':'+textKey(item.text),item])).values()];
}
