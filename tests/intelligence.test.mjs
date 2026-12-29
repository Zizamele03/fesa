import assert from 'node:assert/strict';
import {test} from 'node:test';
import {computeMatch,MATCH_VERSION} from '../src/services/matchEngine.js';
import {buildAiRequest,mergeAiSuggestions} from '../src/services/aiMatchMerge.js';
import {documentedRoleMonths} from '../src/services/experienceDuration.js';
import {getRequirementId,getAttestedSkills,canAttestRequirement} from '../src/services/requirementReviewStore.js';
import {validateResumeAgainstProfile} from '../src/services/resumeTruthLock.js';
import {validateCoverLetterAgainstProfile} from '../src/services/coverLetterTruthLock.js';
import {validateTextAgainstProfile} from '../src/services/claimValidator.js';
import {getCanonicalSkillSet,containsPhrase} from '../src/services/truthLock.js';
import {coverLetterFacts,letterShell} from '../src/services/documentEvidence.js';
import {groundProfile,groundJobAnalysis,sourceContains} from '../server/utils/extractionGrounding.mjs';
import {normalizeProfile} from '../server/utils/schemaValidator.mjs';
import {normalizeJobAnalysis} from '../server/utils/jobAnalysisValidator.mjs';
import {matchNeedsRefresh,documentNeedsRefresh} from '../src/services/applicationFreshness.js';

const profile=extra=>({personal:{fullName:'Test Candidate'},professionalSummary:'',experience:[],education:[],projects:[],certifications:[],skills:{},...extra});
const job=extra=>({requiredSkills:{},preferredSkills:{},...extra});
const req=(text,category='skills.technical',importance='required',sourceQuote=text)=>({text,category,importance,sourceQuote});
const typed=(...requirements)=>job({requirements});
const first=(p,j)=>computeMatch(p,j).requirements[0];
test('empty applicable set is N/A, not 95% or 100%',()=>assert.equal(computeMatch(profile({}),job({keywords:['Excel']})).overallScore,null));
test('all missing required skills yield zero; no free credit from empty categories',()=>assert.equal(computeMatch(profile({skills:{tools:['Excel']}}),typed(req('Kubernetes'))).overallScore,0));
test('perfect one requirement gives 100; keywords and project repetitions do not create requirements',()=>{
  const result=computeMatch(profile({skills:{tools:['Excel']}}),job({requiredSkills:{technical:['Excel'],tools:['Excel']},preferredSkills:{tools:['Excel']},keywords:['Excel','Kubernetes']}));
  assert.equal(result.overallScore,100);assert.equal(result.requirements.length,1);assert.equal(result.requiredCount,1);
});
test('required/preferred weights and required gaps have distinct visible coverage',()=>{
  const m=computeMatch(profile({skills:{tools:['Excel']}}),typed(req('Excel','skills.tools','preferred'),req('Word','skills.tools')));
  assert.equal(m.overallScore,20);assert.equal(m.requiredScore,0);assert.equal(m.preferredScore,100);assert.equal(m.missingRequirements.length,1);
});
test('Java, JavaScript, C, C++, C# and Unicode distinct',()=>{
  assert.equal(first(profile({skills:{languages:['JavaScript','C++','C#']}}),typed(req('Java','skills.languages'))).status,'missing');
  assert.equal(first(profile({skills:{languages:['C++','C#']}}),typed(req('C','skills.languages'))).status,'missing');
  assert.equal(containsPhrase('réception; soins','réception'),true);
  assert.equal(containsPhrase('java-script','Java'),false);
  assert.equal(sourceContains('JavaScript','Java'),false);
});
test('actual lexical aliases count directly; distinct technologies are related, zero credit',()=>{
  const p=profile({skills:{tools:['K8s','Docker'],cloud:['AWS']}});
  assert.equal(first(p,typed(req('Kubernetes'))).score,100);
  const r=first(p,typed(req('Azure')));
  assert.equal(r.relationship,'RELATED_BUT_DIFFERENT');assert.equal(r.score,0);
});
test('negative, learning, colleague and employer-name mentions cannot establish a skill',()=>{
  for(const description of ['Not experienced with Kubernetes','Learning Kubernetes','Our team used Kubernetes','Built tools to replace Kubernetes']) {
    const p=profile({experience:[{company:'Kubernetes Ltd',position:'Clerk',description}]});
    assert.notEqual(first(p,typed(req('Kubernetes'))).status,'matched',description);
  }
  const p=profile({experience:[{company:'Java',position:'Java Developer',description:'Handled records'}]});
  assert.equal(first(p,typed(req('Java'))).status,'missing');
});
test('explicit activity and real evidence reference, including non-IT skills',()=>{
  const p=profile({experience:[{position:'Care Assistant',description:'Provided patient care and maintained records.'}]});
  const r=first(p,typed(req('patient care')));
  assert.equal(r.status,'matched');assert.equal(r.evidence[0].field,'experience.0.description');assert.match(r.evidence[0].text,/patient care/);
});
test('uncertain duplicated skill never becomes an explicit confirmed skill',()=>{
  const p=profile({skills:{tools:['Spark'],uncertain:['Spark']},projects:[{name:'Example',technologies:['Spark']}]});
  assert.equal(getCanonicalSkillSet(p).has('spark'),false);assert.equal(first(p,typed(req('Spark'))).status,'unverified');
});
test('human language not a programming-language match; proficiency not inferred',()=>{
  const p=profile({skills:{humanLanguages:['English','isiZulu'],languages:['Python']}});
  assert.equal(first(p,typed(req('English','skills.languages'))).status,'missing');
  assert.equal(first(p,typed(req('isiZulu','skills.humanLanguages'))).status,'matched');
  assert.equal(first(p,typed(req('Fluent English','skills.humanLanguages'))).status,'unverified');
});
test('alternatives count once; compound attestation disabled',()=>{
  const r=first(profile({skills:{tools:['Google Sheets']}}),typed(req('Excel or Google Sheets','skills.tools')));
  assert.equal(r.status,'matched');assert.equal(r.score,100);assert.equal(canAttestRequirement(r),false);
});
test('arbitrary education fields supported with exact degree and field, no hardcoded industry',()=>{
  const p=profile({education:[{qualification:'Bachelor of Arts',fieldOfStudy:'Museum Studies',institution:'Example'}]});
  assert.equal(first(p,typed(req("Bachelor's degree in Museum Studies",'education'))).status,'matched');
  assert.notEqual(first(p,typed(req("Bachelor's degree in Archaeology",'education'))).status,'matched');
  assert.notEqual(first(p,typed(req("Master's degree in Museum Studies",'education'))).status,'matched');
});
test('qualifications from separate entries cannot combine into an exact credential',()=>{
  const p=profile({education:[{qualification:'Bachelor of Arts',fieldOfStudy:'History'},{qualification:'Diploma',fieldOfStudy:'Accounting'}]});
  assert.notEqual(first(p,typed(req("Bachelor's degree in Accounting",'education'))).status,'matched');
});
test('not-yet-completed qualification is not credited as completed',()=>{
  assert.notEqual(first(profile({education:[{qualification:'Bachelor degree',fieldOfStudy:'Painting',description:'In progress'}]}),typed(req('Bachelor degree in Painting','education'))).status,'matched');
});
test('licence and validity cannot be inferred from work or skill; exact credential distinguished',()=>{
  const p=profile({certifications:[{name:'Driving licence'},{name:'First Aid Certificate'}],skills:{technical:['Driving']}});
  assert.equal(first(p,typed(req('Valid driving licence','licence'))).status,'unverified');
  assert.equal(first(p,typed(req('First Aid Certificate','certification'))).status,'matched');
  assert.equal(first(profile({skills:{technical:['First Aid']}}),typed(req('First Aid Certificate','certification'))).status,'missing');
});
test('date intervals merge overlaps; year-only lower bounds, unknown dates, future dates',()=>{
  const data=[{startDate:'2020-01',endDate:'2022-01'},{startDate:'2021-01',endDate:'2023-01'}];
  assert.equal(documentedRoleMonths(data,new Date('2026-12-01')).months,35);
  assert.equal(documentedRoleMonths([{startDate:'2020',endDate:'2023'}]).months,24);
  assert.equal(documentedRoleMonths([{startDate:'unknown',endDate:'2022'}]).incomplete,true);
  assert.equal(documentedRoleMonths([{startDate:'2099-01',endDate:'2100-01'}]).months,0);
});
test('experience duration direct role time vs skill-specific tenure',()=>{
  const p=profile({experience:[{position:'Care Assistant',startDate:'2020-01',endDate:'2023-01',technologies:['Excel']}]});
  assert.equal(first(p,typed(req('2+ years as Care Assistant','experience'))).status,'matched');
  assert.equal(first(p,typed(req('5 years as Care Assistant','experience'))).status,'partial');
  assert.equal(first(p,typed(req('5 years as Care Assistant','experience'))).score,0);
  assert.equal(first(p,typed(req('2 years of Excel experience','experience'))).status,'partial');
  assert.equal(first(p,typed(req('2 years of Excel experience','experience'))).score,0);
});
test('graduate/no qualifications can score against actual applicable skills',()=>{
  const p=profile({skills:{soft:['Customer service']},education:[]});
  assert.equal(computeMatch(p,typed(req('Customer service','skills.soft'))).overallScore,100);
});
test('AI delegates cross-industry suggestions to review, no manufactured score',()=>{
  const p=profile({skills:{technical:['Stocktaking']},experience:[{position:'Retail assistant',description:'Counted physical stock.'}]});
  const base=computeMatch(p,typed(req('Inventory reconciliation')));
  const request=buildAiRequest(base,p);
  const r=mergeAiSuggestions(base,[{requirementId:request.requirements[0].id,evidenceId:request.evidence.find(e=>e.text==='Stocktaking').id,relationship:'equivalent',explanation:'May be related inventory terminology; verify scope.'}],p);
  assert.equal(r.overallScore,0);assert.notEqual(r.requirements[0].status,'matched');assert.equal(r.requirements[0].aiSuggestion.relationship,'equivalent');assert.equal(r.missingRequirements.length,1);
});
test('AI response with fabricated ID, unsupported relationship or incompatible type rejected',()=>{
  const p=profile({skills:{technical:['Excel']},education:[{qualification:'Diploma'}]});
  const base=computeMatch(p,typed(req('Nursing licence','licence')));
  const request=buildAiRequest(base,p);
  assert.equal(request.requirements.length,0);
  const result=mergeAiSuggestions(base,[{requirementId:'r1',evidenceId:'invented',relationship:'related',explanation:'fake'}],p);
  assert.equal(result.aiAssistedCount,0);assert.equal(result.overallScore,0);
});
test('only atomic skills attested, bound to revision and reversible',()=>{
  const match={schemaVersion:2,requirements:[{category:'skills.tools',requirement:'Excel',importance:'required',status:'missing'},{category:'skills.technical',requirement:'5 years Excel',importance:'required',status:'missing'},{category:'skills.tools',requirement:'Word or Excel',importance:'required',status:'missing'}]};
  const reviews=Object.fromEntries(match.requirements.map(r=>[getRequirementId(r),{decision:'confirmed',matchVersion:2,matchProfileRevision:'rev'}]));
  assert.deepEqual(getAttestedSkills(match,reviews,'rev').map(r=>r.skill),['Excel']);
  assert.equal(getAttestedSkills(match,reviews,'changed').length,0);
  delete reviews[getRequirementId(match.requirements[0])];
  assert.equal(getAttestedSkills(match,reviews,'rev').length,0);
});
test('grounding excludes invented extraction strings and misclassified/negative skills',()=>{
  const p=normalizeProfile({personal:{fullName:'Candidate'},skills:{languages:['isiZulu','Python'],technical:['Kubernetes','Excel','Nuclear engineering']},professionalSummary:'Invented senior director'});
  const result=groundProfile(p,'Candidate\nLanguages: isiZulu\nPython\nNo Kubernetes experience\nExcel');
  assert.equal(result.professionalSummary,'');assert.deepEqual(result.skills.languages,['Python']);assert.deepEqual(result.skills.technical,['Excel']);assert.ok(result.skills.uncertain.includes('isiZulu'));assert.ok(result.skills.uncertain.includes('Kubernetes'));
});
test('job extraction validates original source, preserves duration instead of shortening',()=>{
  const raw='Minimum 3 years of Excel experience. Preferred: Word.';
  const normalized=normalizeJobAnalysis({job:{title:'Assistant'},requiredSkills:{tools:['Excel','Kubernetes']},requirements:[req('Excel','skills.tools','required','Minimum 3 years of Excel experience'),req('Word','skills.tools','preferred','Preferred: Word'),req('Kubernetes')]});
  const result=groundJobAnalysis(normalized,raw);
  assert.equal(result.requirements.length,2);assert.match(result.requirements[0].text,/3 years/);assert.deepEqual(result.requiredSkills.tools,['Excel']);
});
test('resume strips lowercase invented skills, reversed negation, invented metric and role changes',()=>{
  const p=profile({professionalSummary:'Career starter.',skills:{tools:['Excel']},experience:[{position:'Assistant',company:'Acme',description:'Did not supervise staff.',responsibilities:['Processed invoices.','Reduced errors by 10%.']}],education:[{qualification:'Diploma',institution:'Example'}]});
  const raw={summary:'senior nurse with kubernetes.',skillGroups:[{label:'Certified expert',items:['Excel','kubernetes']}],experience:[{company:'Acme',position:'Assistant',bullets:['Supervised staff.','Processed invoices with kubernetes.','Reduced errors by 99%.','Processed invoices.']},{company:'Acme',position:'Senior Assistant',bullets:['Managed staff.']}]};
  const r=validateResumeAgainstProfile(p,raw);
  assert.equal(r.resume.summary,'Career starter.');assert.deepEqual(r.resume.experience[0].bullets,['Processed invoices.']);assert.equal(r.resume.experience.length,1);assert.equal(r.resume.skillGroups[0].label,'Tools');assert.equal(r.resume.education.length,1);assert.ok(r.resume.claimEvidence.length);assert.ok(r.violations.length>=5);
});
test('safe summary exists even when AI omits it; no unsupported seniority invented',()=>{
  const p=profile({skills:{tools:['Excel']}});
  const r=validateResumeAgainstProfile(p,{});
  assert.equal(r.resume.summary,'Skills include Excel.');assert.equal(r.resume.claimEvidence[0].evidence[0].text,'Excel');
});
test('attestation only adds named skill, never fabricated history or summary',()=>{
  const p=profile({experience:[{company:'Acme',position:'Assistant',description:'Processed invoices.'}]});
  const result=validateResumeAgainstProfile(p,{summary:'Expert in Excel',experience:[{company:'Acme',position:'Assistant',bullets:['Used Excel.']}]},{userAttestedSkills:[{skill:'Excel',category:'skills.tools',requirementId:'x'},{skill:'5 years Java',category:'skills.tools'}]});
  assert.equal(result.resume.skillGroups[0].items[0],'Excel');assert.ok(!result.resume.summary.includes('Excel'));assert.deepEqual(result.resume.experience[0].bullets,['Processed invoices.']);
});
test('cover letter only accepts offered full source sentences; job title cannot authorize candidate fact',()=>{
  const p=profile({experience:[{position:'Assistant',company:'Acme',description:'Processed invoices.'}],skills:{tools:['Excel']}});
  const context={company:'Kubernetes Corp',jobTitle:'Kubernetes specialist',tone:'professional',length:'standard'};
  const safe=coverLetterFacts(p).find(f=>f.text.includes('processed invoices'));
  const proposal={...letterShell(context,p.personal.fullName),body:[safe.text,'I am a Kubernetes specialist.','I led 100 staff.','I worked with lowercase healthcare licensing.'],signoff:'Sincerely,\nFake Name'};
  const r=validateCoverLetterAgainstProfile(p,proposal,context);
  assert.match(r.coverLetter.opening,/Kubernetes Corp/);assert.ok(!r.coverLetter.body.join(' ').includes('Kubernetes'));assert.ok(r.coverLetter.body.join(' ').includes(safe.text));assert.equal(r.coverLetter.signoff,'Sincerely,\nTest Candidate');assert.ok(r.violations.length>=4);
});
test('whole-claim scanner fails closed for unknown lowercase facts and altered meaning',()=>{
  const p=profile({experience:[{description:'Did not manage staff.'}]});
  assert.equal(validateTextAgainstProfile(p,'manage staff').safe,false);
  assert.equal(validateTextAgainstProfile(p,'neurosurgery').safe,false);
});
test('legacy matches and edited documents require review; approved copies remain usable',()=>{
  const a={matchAnalysis:{schemaVersion:MATCH_VERSION},matchProfileRevision:'r',resumeProfileRevision:'r',generatedResume:{truthLockVersion:2,userEdited:true,userReviewed:false}};
  assert.equal(matchNeedsRefresh({...a,matchAnalysis:{schemaVersion:1}},'r'),true);
  assert.equal(documentNeedsRefresh(a,'resume','r'),true);
  assert.equal(documentNeedsRefresh({...a,generatedResume:{...a.generatedResume,userReviewed:true}},'resume','r'),false);
});

test('context does not promote Java-script or SQL Server product mentions into other skills',()=>{
  for(const [description,term] of [['Used Java-script in web development.','Java'],['Operated SQL Server.','SQL']]){
    assert.notEqual(first(profile({experience:[{position:'Assistant',description}]}),typed(req(term))).status,'matched');
  }
});
test('non-duration experience can be directly supported by a documented activity',()=>{
  const p=profile({experience:[{position:'Retail assistant',description:'Provided customer service.'}]});
  assert.equal(first(p,typed(req('Experience in customer service','experience'))).status,'matched');
});

test('legacy extracted wording not present in actual job posting cannot be scored or attested',()=>{
 const m=computeMatch(profile({skills:{tools:['Excel','Kubernetes']}}),job({requiredSkills:{tools:['Excel','Kubernetes']}}),'Applicants use Excel.');
 assert.equal(m.applicableCount,1);
 assert.equal(m.excludedCount,1);
 assert.equal(m.requirements.find(r=>r.requirement==='Kubernetes').applicable,false);
 assert.equal(canAttestRequirement(m.requirements.find(r=>r.requirement==='Kubernetes')),false);
});

test('beginner skill is kept with original level but cannot become an unqualified match',()=>{
 const p=profile({skills:{tools:['Basic Excel']}});
 const r=first(p,typed(req('Excel','skills.tools')));
 assert.equal(r.status,'unverified');
 const resume=validateResumeAgainstProfile(p,{skillGroups:[{label:'Tools',items:['Excel','Basic Excel']}]}).resume;
 assert.equal(resume.skillGroups[0].items[0],'Basic Excel');
 assert.equal(resume.skillGroups[0].items.includes('Excel'),false);
});
test('explicit profile duration with exactly the same scope can support requirement',()=>{
 const p=profile({professionalSummary:'3 years of bookkeeping experience'});
 assert.equal(first(p,typed(req('2 years of bookkeeping experience','experience'))).status,'matched');
 assert.notEqual(first(p,typed(req('2 years of nursing experience','experience'))).status,'matched');
});
