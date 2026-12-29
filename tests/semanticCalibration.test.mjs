import assert from 'node:assert/strict';
import {test} from 'node:test';
import {computeMatch,confirmedLabels,MATCH_VERSION} from '../src/services/matchEngine.js';
import {buildAiRequest,mergeAiSuggestions,buildEvidenceMap} from '../src/services/aiMatchMerge.js';
import {semanticAssessmentKey,reusableSemanticAssessment,completedSemanticAssessment} from '../src/services/semanticAssessmentCache.js';
import {suggestRelatedRequirements} from '../server/services/matchSuggestionExtractor.mjs';
import {validateMatchSuggestions,prepareSemanticReview,validateSemanticReview} from '../server/utils/matchSuggestionValidator.mjs';
import {matchForGeneration} from '../src/services/aiProfileData.js';
import {canAttestRequirement,getAttestedSkills,getRequirementId} from '../src/services/requirementReviewStore.js';
import {validateResumeAgainstProfile} from '../src/services/resumeTruthLock.js';
import {SEMANTIC_POLICY_VERSION} from '../src/services/semanticPolicy.js';

const profile=(skills={},extra={})=>({skills,experience:[],projects:[],education:[],certifications:[],...extra});
const match=(p,raw)=>computeMatch(p,{},raw);
function suggestion(base,p,requirement,evidence,relationship='transferable',targetQuote=requirement) {
  const request=buildAiRequest(base,p);
  const r=request.requirements.find(x=>x.text.includes(requirement)),e=request.evidence.find(x=>x.text===evidence);
  assert.ok(r,'Expected requirement '+requirement);assert.ok(e,'Expected evidence '+evidence);
  return {requirementId:r.id,evidenceId:e.id,targetQuote,evidenceQuote:e.text,relationship,explanation:'A relevant documented capability in a different context.',limitation:'The full requested scope is not established.',reviewedRelationship:relationship};
}

test('two reviewed semantic relationships may add limited fit, not confirmed coverage or claims',()=>{
  const p=profile({tools:['Docker']},{experience:[{position:'Retail assistant',description:'Counted physical stock and reconciled discrepancies.'}]});
  const base=match(p,'Requirements\n- Inventory reconciliation\n- Cloud deployment');
  const a=suggestion(base,p,'Inventory reconciliation','Counted physical stock and reconciled discrepancies.','transferable');
  const b=suggestion(base,p,'Cloud deployment','Docker','related');
  const m=mergeAiSuggestions(base,[a,b],p);
  assert.equal(m.overallScore,0);assert.equal(m.requiredConfirmed,0);assert.equal(m.fitScore,25);
  assert.equal(m.baseFitScore,0);assert.equal(m.semanticCreditedCount,2);
  assert.ok(m.requirements.every(r=>r.status==='partial'&&r.relationship==='SEMANTIC_RELATED'));
  assert.deepEqual(matchForGeneration(m).requirements,[]);
  assert.equal(m.missingRequirements.length,2);
});

test('no credit without second review; older and rejected suggestions are advisory',()=>{
  const p=profile({technical:['Stocktaking']});
  const base=match(p,'Requirements\n- Inventory reconciliation');
  const s=suggestion(base,p,'Inventory reconciliation','Stocktaking','transferable');
  const m=mergeAiSuggestions(base,[{...s,reviewedRelationship:undefined}],p);
  assert.equal(m.fitScore,0);assert.equal(m.overallScore,0);assert.equal(m.requirements[0].status,'missing');
  assert.ok(m.requirements[0].aiSuggestion);
});

test('invented quote, shortened negative quote, invented target and unknown ID cannot earn credit',()=>{
  const p=profile({technical:['Stocktaking']},{experience:[{description:'Never conducted reconciliations.'}]});
  const base=match(p,'Requirements\n- Inventory reconciliation');
  const s=suggestion(base,p,'Inventory reconciliation','Stocktaking','transferable');
  for(const bad of [{...s,evidenceQuote:'Managed stock'},{...s,targetQuote:'Financial accounting'},{...s,evidenceId:'e9999'},{...s,requirementId:'r9999'},{...s,targetQuote:'reconciliationn'}]){
    const m=mergeAiSuggestions(base,[bad],p);
    assert.equal(m.fitScore,0);assert.equal(m.semanticCreditedCount,0);
  }
  assert.ok(![...buildEvidenceMap(p).values()].some(e=>e.text.includes('Never')));
});

test('known false equivalents, e.g. JavaScript/Java, cannot increase fit',()=>{
  const p=profile({languages:['JavaScript']});
  const base=match(p,'Requirements\n- Java');
  const s=suggestion(base,p,'Java','JavaScript','equivalent');
  assert.equal(mergeAiSuggestions(base,[s],p).fitScore,0);
  const cloud=profile({cloud:['AWS']});
  const b=match(cloud,'Requirements\n- Azure');
  const t=suggestion(b,cloud,'Azure','AWS','equivalent');
  assert.equal(mergeAiSuggestions(b,[t],cloud).fitScore,b.fitScore);
});

test('strongest bounded semantic estimate wins; duplicates cannot stack, weaker second review constrains credit',()=>{
  const p=profile({technical:['Stocktaking']},{experience:[{description:'Counted physical stock and reconciled discrepancies.'}]});
  const base=match(p,'Requirements\n- Inventory reconciliation');
  const a=suggestion(base,p,'Inventory reconciliation','Stocktaking','transferable');
  const b=suggestion(base,p,'Inventory reconciliation','Counted physical stock and reconciled discrepancies.','equivalent');
  const m=mergeAiSuggestions(base,[a,b,a,b],p);
  assert.equal(m.fitScore,45);
  assert.equal(m.overallScore,0);
  const weaker=mergeAiSuggestions(base,[{...b,reviewedRelationship:'related'}],p);
  assert.equal(weaker.fitScore,20);
});

test('formal qualifications, licence, human languages and protected conditions are never semantic scoring targets',()=>{
  const p=profile({technical:['First Aid'],humanLanguages:['English']},{certifications:[{name:'First Aid Certificate'}]});
  const b=match(p,'Requirements\n- Valid nursing licence\n- Bachelor degree in Nursing\n- Fluent spoken English\n- Right to work in South Africa');
  assert.equal(buildAiRequest(b,p).requirements.length,0);
  assert.equal(b.overallScore,0);
  assert.ok(b.manualConditions.some(x=>x.includes('Right to work')));
});

test('prototype may support a component but cannot satisfy a production/real user gate or become an attested skill',()=>{
  const p=profile({languages:['Python']},{projects:[{name:'Example prototype',description:'Built an LLM prototype to review code changes.'}]});
  const b=match(p,'Requirements\n- At least one LLM or agent system you built yourself that ran in production with real users');
  const r=b.requirements[0];
  assert.equal(r.critical,true);assert.equal(r.status,'partial');assert.equal(r.score,0);assert.equal(r.fitCredit,35);
  assert.ok(r.facets.some(f=>f.label==='production'&&f.status==='unverified'));
  assert.equal(canAttestRequirement(r),false);
  const sem=suggestion(b,p,'At least one LLM','Built an LLM prototype to review code changes.','equivalent','LLM or agent system');
  const m=mergeAiSuggestions(b,[sem],p);
  assert.equal(m.overallScore,0);assert.equal(m.fitScore,35);assert.equal(m.criticalGaps.length,1);
  assert.deepEqual(confirmedLabels(m.requirements),[]);
  const reviews={[getRequirementId(r)]:{decision:'confirmed',matchVersion:MATCH_VERSION,matchProfileRevision:'r'}};
  assert.equal(getAttestedSkills(m,reviews,'r').length,0);
});

test('only actual distinct activity evidence supports compound facets, without splitting denominator',()=>{
  const p=profile({}, {experience:[{description:'Implemented human approval.'},{description:'Implemented retries.'}]});
  const b=match(p,'Requirements\n- Hands-on tool use, evals and failure handling: validating model output, retries, human approval');
  assert.equal(b.requiredCount,1);assert.equal(b.overallScore,0);assert.equal(b.fitScore,50);
  assert.equal(b.requirements[0].status,'partial');
  assert.equal(b.requirements[0].facets.filter(f=>f.status==='supported component').length,2);
  assert.equal(canAttestRequirement(b.requirements[0]),false);
});

test('spoken language proficiency uses actual human-language entry, not prose or programming skill',()=>{
  const raw='Requirements\n- Strong spoken English. You will talk through technical decisions on live calls.';
  const p=profile({humanLanguages:['English']});
  assert.equal(match(p,raw).overallScore,0);assert.equal(match(p,raw).fitScore,35);
  assert.equal(match(profile({humanLanguages:['English (fluent spoken and written)']}),raw).overallScore,100);
  assert.equal(match(profile({humanLanguages:['English (fluent written)']}),raw).overallScore,0);
  assert.equal(match(profile({languages:['English']}),raw).fitScore,0);
  assert.equal(match(profile({humanLanguages:['English']}),'Requirements\n- Good English').overallScore,0);
});
test('human language direct alternatives are separate from programming and unsupported option remains unverified',()=>{
  const b=match(profile({humanLanguages:['French']}),'Requirements\n- English or French');
  assert.equal(b.overallScore,100);assert.equal(b.requiredCount,1);assert.equal(b.requirements[0].matchedAlternative,'French');
  assert.ok(b.requirements[0].facets.some(f=>f.label==='English'&&f.status==='unverified'));
  assert.equal(match(profile({humanLanguages:['Hindi (fluent spoken)']}),'Requirements\n- Strong spoken Hindi').overallScore,100);
});

test('local reviewed cache binds exact posting, revision, evidence, algorithm; no cache on review failure',async()=>{
  const app={company:'Example',jobTitle:'Engineer',jobDescription:'Requirements\nExcel'};
  const args={application:app,profileRevision:'v1',requirements:[{id:'r1',text:'Excel'}],evidence:[{id:'e1',text:'Numbers'}]};
  const key=await semanticAssessmentKey(args);
  assert.ok(key&&key.length===64);
  const stored=completedSemanticAssessment(key,{reviewComplete:true,aiAvailable:true,suggestions:[]});
  const records=[{...app,matchProfileRevision:'v1',matchAnalysis:{schemaVersion:MATCH_VERSION},semanticAssessment:stored}];
  assert.deepEqual(reusableSemanticAssessment(records,key,'v1'),stored);
  assert.equal(await semanticAssessmentKey({...args,application:{...app,jobDescription:'Requirements\r\nExcel'}}),key);
  for(const next of [{...args,profileRevision:'v2'},{...args,application:{...app,jobDescription:'Requirements\nWord'}},{...args,evidence:[{id:'e1',text:'Google Sheets'}]}]){
    const other=await semanticAssessmentKey(next);assert.notEqual(other,key);assert.equal(reusableSemanticAssessment(records,other,next.profileRevision),null);
  }
  assert.equal(reusableSemanticAssessment([{...records[0],semanticAssessment:{...stored,policyVersion:SEMANTIC_POLICY_VERSION-1}}],key,'v1'),null);
  assert.equal(completedSemanticAssessment(key,{reviewComplete:false,suggestions:[]}),null);
  assert.equal(completedSemanticAssessment(key,{reviewComplete:true,aiAvailable:false,suggestions:[]}),null);
});

test('server strips first-model reviewer field and requires second complete response',async()=>{
  const p=profile({tools:['Docker']});
  const base=match(p,'Requirements\n- cloud deployment');
  const input=buildAiRequest(base,p);
  const s=suggestion(base,p,'cloud deployment','Docker','transferable');
  const first=validateMatchSuggestions({suggestions:[s]});
  assert.equal(first.suggestions[0].reviewedRelationship,undefined);
  let calls=0;
  const out=await suggestRelatedRequirements(input,async()=>JSON.stringify(++calls===1?{suggestions:[s]}:{reviews:[{id:'s1',relationship:'related'}]}));
  assert.equal(calls,2);assert.equal(out.reviewComplete,true);assert.equal(out.suggestions[0].reviewedRelationship,'related');
  assert.equal(mergeAiSuggestions(base,out.suggestions,p).fitScore,15);
  calls=0;
  const failed=await suggestRelatedRequirements(input,async()=>{if(++calls===2)throw new Error('quota');return JSON.stringify({suggestions:[s]});});
  assert.equal(failed.reviewComplete,false);assert.equal(mergeAiSuggestions(base,failed.suggestions,p).fitScore,0);
});

test('second reviewer can reject; malformed, duplicate or omitted reviewer IDs fail closed',async()=>{
  const p=profile({tools:['Docker']});const b=match(p,'Requirements\n- cloud deployment');
  const input=buildAiRequest(b,p),s=suggestion(b,p,'cloud deployment','Docker','related');
  const {review}=prepareSemanticReview(validateMatchSuggestions({suggestions:[s]}).suggestions,input.requirements,input.evidence);
  assert.equal(review.length,1);
  assert.equal(validateSemanticReview({reviews:[{id:'s99',relationship:'related'}]},review),null);
  assert.equal(validateSemanticReview({reviews:[]},review),null);
  assert.equal(validateSemanticReview({reviews:[{id:'s1',relationship:'related'},{id:'s1',relationship:'related'}]},review),null);
  let calls=0;
  const out=await suggestRelatedRequirements(input,async()=>JSON.stringify(++calls===1?{suggestions:[s]}:{reviews:[{id:'s1',relationship:'reject'}]}));
  assert.equal(out.reviewComplete,true);assert.equal(mergeAiSuggestions(b,out.suggestions,p).fitScore,0);
});

test('semantic request omits contact-like data, references, human language, unconfirmed training and duplicate terms',()=>{
  const p=profile({tools:['Excel','Excel'],humanLanguages:['English'],uncertain:['Spark'],technical:['Spark']},{personal:{email:'private@example.test'},references:[{email:'ref@example.test'}],projects:[{technologies:['Excel'],description:'Learning cloud deployment.'}],experience:[{description:'Contact private@example.test for verification.'}]});
  const b=match(p,'Requirements\n- Spreadsheet software');
  const request=buildAiRequest(b,p);
  assert.equal(request.evidence.filter(e=>e.text==='Excel').length,1);
  assert.ok(request.evidence.every(e=>!/(?:@|Spark|Learning|English)/u.test(e.text)));
  assert.ok(!JSON.stringify(request.evidence).includes('ref@example.test'));
});
test('manual exclusivity variants collapse while distinct conditions remain',()=>{
  const b=match(profile({tools:['Excel']}),'Full time, your only job\nThis is a full-time seat and it has to be your only job.\nRequirements\n- Excel\nNot a fit if\n- You freelance or contract for other clients and would keep them alongside this job.');
  assert.equal(b.manualConditions.filter(x=>x.includes('only job')).length,1);
  assert.ok(b.manualConditions.some(x=>x.includes('freelance')));
});
test('AI-related requirement never becomes resume fact without separate user attestation',()=>{
  const p=profile({tools:['Docker']});const b=match(p,'Requirements\n- cloud deployment');
  const m=mergeAiSuggestions(b,[suggestion(b,p,'cloud deployment','Docker','related')],p);
  assert.deepEqual(matchForGeneration(m).requirements,[]);
  const resume=validateResumeAgainstProfile({...p,personal:{fullName:'Anonymous'}},{summary:'Cloud deployment expert.',skillGroups:[{label:'Tools',items:['Docker','cloud deployment']}]},{matchAnalysis:m}).resume;
  assert.ok(!JSON.stringify(resume.skillGroups).includes('cloud deployment'));
  assert.ok(!resume.summary.includes('Cloud deployment expert'));
});

// Synthetic regression inspired by the repeated real-world outcome; no CV
// or identifying information. Mock semantic judgements, not live model output.
test('Blacksmith-style regression keeps 7 normalized requirements and confirms only REST APIs',()=>{
  const p=profile({languages:['Python','JavaScript'],frameworks:['Node.js'],tools:['Docker'],technical:['REST APIs']},{
    projects:[{name:'AI prototype',description:'Built an LLM prototype to review code changes.'}],
    experience:[{position:'Developer',startDate:'2026-02',endDate:'2026-12',description:'Performed functional and integration testing.',technologies:['Node.js']}]});
  const posting=`Full time, your only job
This is a full-time seat and it has to be your only job.
What You Bring
- 2+ years building production software in Python or TypeScript / Node.js.
- At least one LLM or agent system you built yourself that ran in production with real users.
- Hands-on tool use, evals and failure handling: validating model output, retries, human approval.
- REST APIs, webhooks and cloud deployment.
- Strong spoken English. You will talk through technical decisions on live calls with a US team.
Not a fit if
- Your LLM work is demos, tutorials or chat prompting.`;
  const b=match(p,posting);
  const s=[suggestion(b,p,'Hands-on tool use','Performed functional and integration testing.','transferable','evals'),suggestion(b,p,'cloud deployment','Docker','related')];
  const m=mergeAiSuggestions(b,s,p),second=mergeAiSuggestions(match(p,posting),s,p);
  assert.deepEqual(m,second);
  assert.equal(m.requiredCount,7);assert.equal(m.requiredConfirmed,1);assert.equal(m.overallScore,14);
  assert.equal(m.baseFitScore,24);assert.equal(m.fitScore,31);
  assert.equal(m.semanticCreditedCount,2);
  assert.equal(m.criticalGaps.length,2);
  assert.equal(m.requirements.find(r=>r.requirement==='webhooks').status,'missing');
  assert.deepEqual(confirmedLabels(m.requirements),['REST APIs']);
});

test('explicit advanced proficiency does not establish native or fluent language',()=>{
  const p=profile({humanLanguages:['English (advanced spoken)']});
  assert.equal(match(p,'Requirements\n- Native spoken English').overallScore,0);
  assert.equal(match(p,'Requirements\n- Fluent spoken English').overallScore,0);
  assert.equal(match(p,'Requirements\n- Strong spoken English').overallScore,100);
});

test('cross-industry capability credit remains separate from confirmation',()=>{
  const cases=[
    ['Lesson planning','Prepared weekly instructional activities for primary pupils.'],
    ['Hazard inspections','Checked machinery and documented workplace safety hazards.'],
    ['Customer complaint resolution','Handled customer concerns at a retail counter.']
  ];
  for(const [requirement,evidence] of cases){
    const p=profile({},{experience:[{description:evidence}]});
    const b=match(p,'Requirements\n- '+requirement);
    const s=suggestion(b,p,requirement,evidence,'transferable');
    const m=mergeAiSuggestions(b,[s],p);
    assert.equal(m.overallScore,b.overallScore);
    assert.ok(m.fitScore>=b.fitScore);
    assert.ok(m.fitScore<=35);
  }
});

test('malformed first-pass suggestions cannot be cached as a successful empty review',async()=>{
  const p=profile({tools:['Docker']});
  const b=match(p,'Requirements\n- Cloud deployment');
  const input=buildAiRequest(b,p);
  const out=await suggestRelatedRequirements(input,async()=>JSON.stringify({suggestions:[{requirementId:'invented'}]}));
  assert.equal(out.reviewComplete,false);
  assert.deepEqual(out.suggestions,[]);
  const empty=await suggestRelatedRequirements(input,async()=>JSON.stringify({suggestions:[]}));
  assert.equal(empty.reviewComplete,true);
});
