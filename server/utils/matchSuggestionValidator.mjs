import { SEMANTIC_RELATIONSHIPS, validSemanticAnchors } from '../../src/services/semanticPolicy.js';
const str=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';

export function validateMatchSuggestions(rawResponse) {
  if(!rawResponse||!Array.isArray(rawResponse.suggestions))return {valid:false,suggestions:[]};
  const suggestions=[];
  for(const item of rawResponse.suggestions.slice(0,80)){
    if(!item||typeof item!=='object')continue;
    const requirementId=str(item.requirementId,200),evidenceId=str(item.evidenceId,200),relationship=str(item.relationship,30),explanation=str(item.explanation,400);
    if(!requirementId||!evidenceId||!SEMANTIC_RELATIONSHIPS.has(relationship)||!explanation)continue;
    const targetQuote=str(item.targetQuote,400),evidenceQuote=str(item.evidenceQuote,400),limitation=str(item.limitation,240);
    if(item.targetQuote!==undefined||item.evidenceQuote!==undefined||item.limitation!==undefined){
      if(!targetQuote||!evidenceQuote||!limitation)continue;
      suggestions.push({requirementId,evidenceId,relationship,explanation,targetQuote,evidenceQuote,limitation});
    }else suggestions.push({requirementId,evidenceId,relationship,explanation});
    // A provider response cannot grant its own reviewedRelationship.
  }
  return {valid:true,suggestions};
}

export function prepareSemanticReview(suggestions,requirements,evidence) {
  const reqs=new Map(requirements.map(r=>[r.id,r])),sources=new Map(evidence.map(e=>[e.id,e]));
  const valid=[],seen=new Set(),counts=new Map(),review=[];
  for(const s of suggestions){
    const req=reqs.get(s.requirementId),e=sources.get(s.evidenceId);
    if(!req||!e)continue;
    const key=JSON.stringify([s.requirementId,s.evidenceId,s.targetQuote||'']);
    if(seen.has(key))continue;
    seen.add(key);
    if(s.targetQuote&&!validSemanticAnchors(s,req,e))continue;
    if((counts.get(s.requirementId)||0)>=3)continue;
    counts.set(s.requirementId,(counts.get(s.requirementId)||0)+1);
    const index=valid.push(s)-1;
    if(s.targetQuote)review.push({id:'s'+(index+1),requirement:req.text,targetQuote:s.targetQuote,type:req.type,critical:req.critical,
      evidence:e.text,evidenceKind:e.kind,sourceType:e.sourceType,context:e.context});
  }
  // One batched reviewer, max 24 pairs; at most three per requirement.
  return {suggestions:valid,review:review.sort((a,b)=>Number(b.critical)-Number(a.critical)).slice(0,24)};
}
export function validateSemanticReview(raw,pairs) {
  if(!raw||!Array.isArray(raw.reviews))return null;
  const allowed=new Set(pairs.map(p=>p.id)),out=new Map();
  for(const row of raw.reviews){
    if(!row||!allowed.has(row.id)||out.has(row.id)||!(row.relationship==='reject'||SEMANTIC_RELATIONSHIPS.has(row.relationship)))return null;
    out.set(row.id,row.relationship);
  }
  return out.size===allowed.size?out:null;
}
