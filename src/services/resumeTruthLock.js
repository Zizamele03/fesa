import { buildSources, clean, list, sourceEvidence, exactExcerpt, skillEquivalent, isAtomicSkill, isDocumentSkill, canAttestRequirement, textKey } from './evidenceModel.js';
import { safeSummaryFacts, recordLines, findExactLine, TRUTH_LOCK_VERSION } from './documentEvidence.js';

const labels={technical:'Technical Skills',soft:'Professional Skills',tools:'Tools',frameworks:'Frameworks',languages:'Programming Languages',queryLanguages:'Query Languages',humanLanguages:'Human Languages',databases:'Databases',cloud:'Cloud Platforms',cloudTechnologies:'Cloud Platforms'};
const dates = row=>[clean(row.startDate),row.current&&!row.endDate?'Present':clean(row.endDate)].filter(Boolean).join(' – ');
const same=(a,b)=>clean(a)&&clean(b)&&textKey(a)===textKey(b);

export function validateResumeAgainstProfile(profile,resume,options={}) {
  if(!profile||!resume||typeof profile!=='object'||typeof resume!=='object')throw new Error('Career Profile and resume are required.');
  const violations=[],claimEvidence=[];
  const reject=(field,claim,reason)=>violations.push({field,claim,reason});
  const record=(field,text,evidence)=>{if(clean(text))claimEvidence.push({field,text,evidence});};
  const allSources=buildSources(profile);
  const skills=allSources.filter(s=>isDocumentSkill(s,profile));
  const approved=list(options.userAttestedSkills).filter(s=>s&&typeof s==='object'&&canAttestRequirement({category:s.category,requirement:s.skill}))
    .map(s=>({text:s.skill,sourceType:'user_attestation',sourceId:s.requirementId||'application-review',field:s.category,sourceTitle:'User-attested skill',category:s.category.slice(7),atomic:true}));
  const validated={
    schemaVersion:1,truthLockVersion:TRUTH_LOCK_VERSION,contact:{fullName:profile.personal?.fullName||'',email:profile.personal?.email||'',phone:profile.personal?.phone||'',location:profile.personal?.location||'',links:[profile.personal?.linkedin,profile.personal?.github,profile.personal?.portfolio].filter(Boolean)},
    summary:'',skillGroups:[],experience:[],projects:[],education:[],certifications:[],achievements:[],references:[],referencesIncluded:false,userEdited:false,
  };
  const proposedSummary=clean(resume.summary);
  const original=clean(profile.professionalSummary);
  // Use the original source summary as a whole, or generate a safe locally
  // composed summary. No combining arbitrary fragments from different roles.
  const summaryFacts=safeSummaryFacts(profile,options.matchAnalysis);
  const fallback=summaryFacts.text;
  const supportedSummary=proposedSummary&&(exactExcerpt(proposedSummary,original)||exactExcerpt(proposedSummary,fallback));
  validated.summary=fallback;
  if(proposedSummary&&!supportedSummary)reject('summary',proposedSummary,'Replaced an unsupported paraphrase with a source-based summary.');
  if(validated.summary)record('summary',validated.summary,summaryFacts.evidence);

  const groups=new Map();
  const usedSkills=[];
  const addSkill=(s)=>{
    if(usedSkills.some(x=>skillEquivalent(x,s.text)))return;
    usedSkills.push(s.text);
    const label=labels[s.category]||'Additional Skills';
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(s.text);
    record('skills.'+label,s.text, [sourceEvidence(s)]);
  };
  for(const group of list(resume.skillGroups)){
    for(const value of list(group.items)){
      const match=[...skills,...approved].find(s=>s.atomic?skillEquivalent(s.text,value):exactExcerpt(s.text,value));
      if(match)addSkill(match);
      else reject('skillGroups',value,'Not a directly supported or application-attested skill.');
    }
  }
  // If AI omitted all confirmed skills, restore up to a useful selection.
  if(!skills.some(s=>usedSkills.some(used=>skillEquivalent(s.text,used)))) skills.slice(0,20).forEach(addSkill);
  approved.forEach(addSkill);
  validated.skillGroups=[...groups].map(([label,items])=>({label,items}));

  // AI selects/reorders complete profile entries, not source identity or
  // invented dates. Ambiguous same-name records are not merged.
  const section=(key,generated,find,render,appendMissing=false)=>{
    const originals=list(profile[key]);const seen=new Set();
    for(const raw of list(generated)){
      const indices=originals.map((row,i)=>find(row,raw)?i:-1).filter(i=>i>=0);
      if(indices.length!==1){reject(key,JSON.stringify(raw).slice(0,300),'No unique exact profile record.');continue;}
      const i=indices[0];if(seen.has(i))continue;
      seen.add(i);validated[key].push(render(originals[i],raw,i));
    }
    if(appendMissing)originals.forEach((row,i)=>{if(!seen.has(i)&&Object.values(row).some(v=>typeof v==='string'&&v.trim()))validated[key].push(render(row,{},i));});
  };
  function rowEvidence(key,i,text){
    return [{sourceType:key==='projects'?'project':key==='certifications'?'certification':key,sourceId:String(profile[key][i].id??key+'-'+i),field:key+'.'+i,text}];
  }
  section('experience',resume.experience,(row,raw)=>same(row.company,raw.company)&&same(row.position,raw.position),
    (row,raw,i)=>{
      const lines=recordLines(row,['description','responsibilities','achievements']);
      const accepted=[];
      for(const bullet of list(raw.bullets)){
        const originalLine=findExactLine(lines,bullet);
        if(originalLine&&!accepted.includes(originalLine))accepted.push(originalLine);
        else if(!originalLine)reject('experience.'+i+'.bullets',bullet,'Changed or unsupported wording; original profile facts retained.');
      }
      const bullets=accepted.length?accepted:lines;
      bullets.forEach((line,j)=>record('experience.'+i+'.bullets.'+j,line,allSources.filter(s=>s.field.startsWith('experience.'+i+'.')&&exactExcerpt(line,s.text)).map(sourceEvidence)));
      record('experience.'+i+'.identity',[row.position,row.company,dates(row)].filter(Boolean).join(' — '),rowEvidence('experience',i,[row.position,row.company,dates(row)].filter(Boolean).join(' — ')));
      return {company:row.company||'',position:row.position||'',location:row.location||'',dates:dates(row),bullets};
    },true);
  section('projects',resume.projects,(row,raw)=>same(row.name,raw.name),(row,raw,i)=>{
    const description=clean(row.description);
    if(clean(raw.description)&&!exactExcerpt(raw.description,description))reject('projects.'+i+'.description',raw.description,'Project description differs from the original profile.');
    record('projects.'+i+'.description',description,rowEvidence('projects',i,description));
    return {name:row.name||'',description,technologies:list(row.technologies).filter(isAtomicSkill),url:row.url||''};
  });
  section('education',resume.education,(row,raw)=>same(row.qualification,raw.qualification)&&(!row.institution&&!raw.institution||same(row.institution,raw.institution))&&(!raw.fieldOfStudy||same(row.fieldOfStudy,raw.fieldOfStudy)),(row,raw,i)=>{
    void raw;const value={qualification:row.qualification||'',fieldOfStudy:row.fieldOfStudy||'',institution:row.institution||'',location:row.location||'',dates:dates(row),description:row.description||''};
    record('education.'+i,value.qualification,rowEvidence('education',i,value.qualification));return value;
  },true);
  section('certifications',resume.certifications,(row,raw)=>same(row.name,raw.name)&&(!raw.issuer||same(row.issuer,raw.issuer)),(row,raw,i)=>{
    void raw;record('certifications.'+i,row.name,rowEvidence('certifications',i,row.name));return {name:row.name||'',issuer:row.issuer||'',date:row.date||'',url:row.url||'',credentialId:row.credentialId||''};
  },true);
  section('achievements',resume.achievements,(row,raw)=>same(row.title,raw.title),(row,raw,i)=>{
    void raw;record('achievements.'+i,row.title,rowEvidence('achievements',i,row.title));return {title:row.title||'',description:row.description||'',date:row.date||''};
  });
  validated.references=list(profile.references).map(r=>Object.fromEntries(['name','title','organization','relationship','email','phone','notes'].map(k=>[k,r[k]||''])));
  validated.referencesIncluded=validated.references.length>0&&Boolean(options.referencesIncluded);
  validated.userEdited=Boolean(options.userEdited);
  validated.claimEvidence=claimEvidence;
  return {resume:validated,violations,stats:{violationCount:violations.length,cleaned:violations.length>0}};
}
