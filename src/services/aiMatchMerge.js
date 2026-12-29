import { buildSources, categoryCompatible, sourceEvidence, containsPhrase, list, clean, textKey, skillEquivalent } from './evidenceModel.js';
import { canonicalizeSkill, normalizeTerm, STOP_WORDS } from './aliasMap.js';
import { classifyRelationship } from './relatedTechnologies.js';
import { summarizeMatch, MATCH_VERSION } from './matchEngine.js';
import { dedupeEvidence } from './requirementFacets.js';
import { SEMANTIC_RELATIONSHIPS, positiveSemanticEvidence, semanticCompatible, semanticFitCredit, validSemanticAnchors, weakerRelationship, isPrivateEvidenceText } from './semanticPolicy.js';

export function buildEvidenceMap(profile) {
  return new Map(buildSources(profile).filter(s=>positiveSemanticEvidence(s)&&!list(profile.skills?.uncertain).some(u=>skillEquivalent(u,s.text)))
    .map(s=>['e'+s.evidenceId,{...s,id:'e'+s.evidenceId}]));
}
function compatible(req,e,legacy=false) {
  if(!legacy)return semanticCompatible(req,e);
  if (req.category.startsWith('skills.')) return ['skill','experience','project','career_profile','achievement'].includes(e.sourceType) && categoryCompatible(e,req.category);
  return req.category==='experience'&&e.sourceType==='experience';
}
export function buildAiRequest(baseMatch,profile) {
  const legacy=baseMatch?.schemaVersion!==MATCH_VERSION;
  const reqs=list(baseMatch?.requirements).map((r,i)=>({r,id:'r'+(i+1)}))
    .filter(({r})=>r.applicable!==false && (legacy?['missing','unverified'].includes(r.status):r.status!=='matched') &&
      r.requirement?.length<=400&&!isPrivateEvidenceText(r.requirement)&&
      (legacy||semanticCompatible(r,{sourceType:'experience',category:''})))
    .sort((a,b)=>Number(b.r.importance==='required')-Number(a.r.importance==='required')).slice(0,40);
  const evidenceMap=buildEvidenceMap(profile);
  // Prioritize concrete activities, relevant terms and distinct source types.
  // Keep enough varied context for novel terminology with no lexical overlap.
  const pool=[...evidenceMap.values()].filter(e=>reqs.some(({r})=>compatible(r,e,legacy)));
  const ranked=pool.slice().sort((a,b)=>Number(b.sourceType!=='skill')-Number(a.sourceType!=='skill'));
  const unique=new Map();
  for(const e of ranked){
    const key=textKey(e.text);
    // Deduplicate repeated terms, but preserve a distinct category when it
    // affects semantics (especially human vs programming language).
    const identity=key+'|'+(e.category==='humanLanguages'?'human':'other');
    if(!unique.has(identity))unique.set(identity,e);
  }
  const score=(e,r)=>normalizeTerm(r.requirement).split(' ').filter(t=>t.length>2&&!STOP_WORDS.has(t)&&containsPhrase(e.text,t)).length;
  const selected=[],seen=new Set();
  const add=e=>{if(e&&!seen.has(e.id)&&selected.length<60){selected.push(e);seen.add(e.id);}};
  // One highly relevant item per requirement before filling a balanced pool.
  for(const {r} of reqs){
    const relevant=[...unique.values()].filter(e=>compatible(r,e,legacy)).sort((a,b)=>score(b,r)-score(a,r));
    if(relevant[0]&&score(relevant[0],r)>0)add(relevant[0]);
  }
  const groups=new Map();
  for(const e of unique.values()){
    if(!groups.has(e.sourceType))groups.set(e.sourceType,[]);
    groups.get(e.sourceType).push(e);
  }
  for(const group of groups.values())group.sort((a,b)=>Math.max(0,...reqs.map(({r})=>score(b,r)))-Math.max(0,...reqs.map(({r})=>score(a,r))));
  while(selected.length<60&&[...groups.values()].some(g=>g.length))for(const group of groups.values())if(group.length)add(group.shift());
  const requirements=reqs.map(({r,id})=>({id,text:r.requirement,type:r.category,importance:r.importance,critical:Boolean(r.critical),facets:list(r.facets).filter(f=>f.kind!=='capability'&&f.label.length<=160).slice(0,8).map(f=>({label:f.label,kind:f.kind}))}));
  const evidence=selected.map(e=>({id:e.id,text:e.text,sourceType:e.sourceType,type:e.category||e.sourceType,kind:e.atomic?'named':'activity',
      // A title is context only, never the evidence quote. Exclude contact-like strings.
      context:isPrivateEvidenceText(e.sourceTitle)?'':clean(e.sourceTitle).slice(0,100)}));
  // Measure UTF-8 bytes, not JS characters. Keep the sent request within the
  // existing server's budget even for long multi-language job postings.
  while(evidence.length&&new TextEncoder().encode(JSON.stringify({requirements,evidence})).byteLength>58000)evidence.pop();
  while(requirements.length&&new TextEncoder().encode(JSON.stringify({requirements,evidence})).byteLength>58000)requirements.pop();
  return {requirements,evidence,evidenceMap};
}
export function mergeAiSuggestions(baseMatch,rawSuggestions,profile) {
  const legacy=baseMatch.schemaVersion!==MATCH_VERSION;
  const {requirements,evidence,evidenceMap}=buildAiRequest(baseMatch,profile);
  const allowed=new Set(requirements.map(r=>r.id)),sent=new Set(evidence.map(e=>e.id));
  const accepted=new Map();
  for(const item of list(rawSuggestions).slice(0,80)){
    if(!item||typeof item!=='object')continue;
    const {requirementId,evidenceId,relationship,explanation}=item;
    if(!allowed.has(requirementId)||!sent.has(evidenceId)||!SEMANTIC_RELATIONSHIPS.has(relationship)||
      typeof explanation!=='string'||!explanation.trim()||explanation.length>400)continue;
    const req=baseMatch.requirements[Number(requirementId.slice(1))-1],e=evidenceMap.get(evidenceId);
    if(!req||!e||!compatible(req,e,legacy))continue;
    const pair={...item,explanation:explanation.trim()};
    // Older provider responses without full anchors can be displayed, never
    // credited. Malformed anchors cannot masquerade as reviewed evidence.
    const hasAnchors=Boolean(pair.targetQuote||pair.evidenceQuote||pair.limitation);
    if(hasAnchors&&!validSemanticAnchors(pair,req,e))continue;
    if(!hasAnchors&&pair.reviewedRelationship)continue;
    const credit=legacy?0:semanticFitCredit(pair,req,e);
    const existing=accepted.get(requirementId)||[];
    if(existing.some(x=>x.e.id===e.id&&textKey(x.pair.targetQuote)===textKey(pair.targetQuote)))continue;
    if(legacy&&existing.length)continue;
    existing.push({e,pair,credit});
    accepted.set(requirementId,existing);
  }
  const updated=baseMatch.requirements.map((r,i)=>{
    const suggestions=accepted.get('r'+(i+1));
    if(!suggestions)return r;
    // Never sum multiple suggestions for the same original requirement.
    const ordered=suggestions.slice().sort((a,b)=>b.credit-a.credit||a.e.id.localeCompare(b.e.id)||textKey(a.pair.targetQuote).localeCompare(textKey(b.pair.targetQuote))).slice(0,3);
    const leading=ordered[0],credit=leading.credit;
    const baseFit=r.baseFitCredit??r.fitCredit??0;
    const fitCredit=Math.max(baseFit,credit);
    const semanticIncreased=fitCredit>baseFit;
    const deterministic=legacy&&r.category.startsWith('skills.')&&leading.e.atomic?classifyRelationship(canonicalizeSkill(leading.e.text),canonicalizeSkill(r.requirement)):null;
    const recognized=legacy&&['RELATED_BUT_DIFFERENT','TRANSFERABLE'].includes(deterministic);
    const display=ordered.map(({e,pair,credit})=>({
      relationship:pair.relationship,explanation:pair.explanation,targetQuote:clean(pair.targetQuote),limitation:clean(pair.limitation),
      reviewedRelationship:credit?weakerRelationship(pair.relationship,pair.reviewedRelationship):null,
      fitCredit:credit,evidence:sourceEvidence(e),
    }));
    const facets=list(r.facets).map(f=>{
      if(['constraint','context','language'].includes(f.kind)||f.status==='supported component')return f;
      const related=display.filter(d=>d.fitCredit>0&&d.targetQuote&&containsPhrase(f.label,d.targetQuote));
      return related.length?{...f,status:'semantic estimate',evidence:dedupeEvidence([...list(f.evidence),...related.map(d=>d.evidence)],2)}:f;
    });
    return {...r,...(recognized?{status:'partial',relationship:deterministic}:{}),
      ...(semanticIncreased?{status:'partial',relationship:'SEMANTIC_RELATED'}:{}),
      aiAssisted:true,aiSuggestion:display[0],aiSuggestions:display,facets,
      evidence:dedupeEvidence([...list(r.evidence),...display.map(d=>d.evidence)]),
      explanation:recognized?'Related capability; not confirmed possession.':semanticIncreased?'AI-reviewed semantic relationship supports limited estimated fit, not confirmed possession. The full requirement and any constraints remain unverified.':r.explanation,
      baseFitCredit:baseFit,fitCredit,semanticIncreased,score:r.score,
    };
  });
  return summarizeMatch(updated,{...baseMatch,aiAssisted:accepted.size>0,aiAssistedCount:accepted.size,
    semanticCreditedCount:updated.filter(r=>r.semanticIncreased).length});
}
