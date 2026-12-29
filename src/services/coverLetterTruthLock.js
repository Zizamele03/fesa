import { clean, list, exactExcerpt } from './evidenceModel.js';
import { coverLetterFacts, letterShell, selectOfferedFacts, TRUTH_LOCK_VERSION } from './documentEvidence.js';

export function validateCoverLetterAgainstProfile(profile,coverLetter,context={}) {
  if(!profile||!coverLetter||typeof profile!=='object'||typeof coverLetter!=='object')throw new Error('Career Profile and cover letter are required.');
  const facts=coverLetterFacts(profile,context.matchAnalysis);
  const shell=letterShell(context,profile.personal?.fullName);
  const violations=[],claimEvidence=[];
  const reject=(field,claim)=>violations.push({field,claim,reason:'Wording was not an offered source-backed statement; safe wording used instead.'});
  for(const field of ['greeting','opening','closing','signoff']){
    if(clean(coverLetter[field])&&!exactExcerpt(coverLetter[field],shell[field]))reject(field,coverLetter[field]);
  }
  const targetCount=context.length==='short'?2:context.length==='detailed'?6:4;
  const chosen=[];
  for(const [i,paragraph] of list(coverLetter.body).entries()){
    const selected=selectOfferedFacts(paragraph,facts);
    if(!selected.length){if(clean(paragraph))reject('body['+i+']',paragraph);continue;}
    for(const fact of selected)if(!chosen.some(f=>f.text===fact.text))chosen.push(fact);
  }
  // Keep document usable even if the AI invents every body sentence. Choose
  // relevant already-constructed statements, not a second unbounded AI call.
  for(const fact of facts) {
    if(chosen.length>=targetCount)break;
    if(!chosen.some(f=>f.text===fact.text))chosen.push(fact);
  }
  const safe=chosen.slice(0,targetCount);
  const body=[];
  for(let i=0;i<safe.length;i+=2){
    const group=safe.slice(i,i+2);
    body.push(group.map(f=>f.text).join(' '));
    group.forEach(f=>claimEvidence.push({field:'body.'+(body.length-1),text:f.text,evidence:f.evidence}));
  }
  return {coverLetter:{schemaVersion:1,truthLockVersion:TRUTH_LOCK_VERSION,...shell,body,claimEvidence},violations,stats:{violationCount:violations.length,cleaned:violations.length>0}};
}
