// Facets explain a requirement, never become additional scored requirements.
// They are literal excerpts from the normalized posting, not model claims.
import { clean, list, textKey, isAtomicSkill, skillEquivalent, sourceContains, sourceEvidence, buildSources, containsPhrase, categoryCompatible, skillMention, explicitSkillEvidence, contextualSkillEvidence } from './evidenceModel.js';
import { normalizeTerm } from './aliasMap.js';
import { durationRequirement } from './experienceDuration.js';
import { positiveSemanticEvidence } from './semanticPolicy.js';

const generic = /^(?:work|experience|software|systems?|project|projects|skills?|team|development|management|production|communication|tools?|data|technology|support|testing|approval|model|analysis|quality|design|operations|service|system|process)$/iu;
const gatePattern = /\b(?:production|real (?:users|customers|patients)|post[- ]qualification|full[- ]time|paid|recent|within\s+\d+|senior|expert|advanced|proficien(?:t|cy)|fluen(?:t|cy)|valid|current|registr(?:ation|ered)|licen[cs]e|certif(?:ication|ied|icate)|degree|diploma)\b/giu;

export function requirementFacets(req) {
  const text=clean(req.requirement), facets=[];
  const add=(label,kind)=>{label=clean(label).replace(/[.;]$/u,'');if(label&&sourceContains(text,label)&&!facets.some(f=>textKey(f.label)===textKey(label)))facets.push({label,kind});};
  const duration=durationRequirement(text);
  if(duration)add(duration.phrase,'constraint');
  for(const m of text.matchAll(gatePattern))add(m[0],'constraint');
  if(req.category==='skills.humanLanguages'){
    if(req.options?.length){for(const option of req.options)add(option,'alternative');return facets.slice(0,12);}
    const first=text.split(/\.\s+(?=You (?:will|must|would|should)\b)/iu)[0];
    add(first,'language');
    if(first!==text)add(text.slice(first.length).replace(/^\.\s*/u,''),'context');
    return facets.slice(0,12);
  }
  if(req.options?.length)for(const option of req.options)add(option,'alternative');
  if(req.category==='experience'&&text.includes(':')){
    const [head,...tail]=text.split(':');
    // Keep shared scope, and explain the examples after the colon separately.
    add(head,'context');
    const headParts=head.replace(/^hands[ -]on\s+/iu,'').split(/,\s*(?:and\s+)?|\s+and\s+/iu);
    if(headParts.length>1&&!/\bor\b/iu.test(head)){
      for(const part of headParts)if(isAtomicSkill(part.trim()))add(part,'activity');
    }
    for(const part of tail.join(':').split(/,\s*(?:and\s+)?|\s+and\s+/iu)){
      if(isAtomicSkill(part.trim().replace(/[.;]$/u,'')))add(part,'activity');
    }
  }
  if(!facets.some(f=>['activity','alternative','language'].includes(f.kind)))add(text,'capability');
  return facets.slice(0,12);
}

export function dedupeEvidence(items, limit=4) {
  const ranked=list(items).filter(e=>clean(e?.text)).slice().sort((a,b)=>
    Number(['experience','project','achievement'].includes(b.sourceType))-Number(['experience','project','achievement'].includes(a.sourceType)));
  const byText=new Map();
  for(const e of ranked){
    const key=textKey(e.text);
    if(!byText.has(key))byText.set(key,{...e});
    else{
      const existing=byText.get(key);
      const other=clean(e.sourceTitle);
      if(other&&other!==existing.sourceTitle)existing.alsoListedIn=[...new Set([...(existing.alsoListedIn||[]),other])].slice(0,4);
    }
  }
  return [...byText.values()].slice(0,limit);
}

function namedEvidence(req,profile) {
  if(req.category!=='experience'&&!req.scopeBearing)return [];
  return buildSources(profile).filter(s=>s.atomic&&categoryCompatible(s,req.category==='experience'?'skills.technical':req.category)&&
    normalizeTerm(s.text).length>=3&&!generic.test(s.text)&&skillMention(req.requirement,s.text));
}

// A positive explicit profile fragment can support a constituent activity,
// but never proves the full qualified requirement or experience duration.
export function scopedEvidence(req,profile) {
  const facets=requirementFacets(req);
  const named=namedEvidence(req,profile);
  const sources=[...named];
  const details=facets.map(f=>{
    if(f.kind==='constraint'||f.kind==='context'||f.kind==='language')return {...f,status:'unverified',evidence:[]};
    let evidence=[];
    if(f.kind==='activity'||f.kind==='alternative'){
      evidence=[...explicitSkillEvidence(profile,f.label,'skills.technical'),...contextualSkillEvidence(profile,f.label,'skills.technical')];
      // Safe fragment is still only evidence for a constituent, not its context.
    }else if(f.kind==='capability'){
      evidence=named.filter(s=>skillMention(f.label,s.text));
      // In a scope-bearing project requirement, a project description may
      // explicitly name the requested system, even when it is a prototype.
      // Only use named multi-word fragments or exact technical abbreviations,
      // never shared generic words or the entire project title alone.
      const candidates=buildSources(profile).filter(s=>['project','experience','career_profile','achievement'].includes(s.sourceType)&&!s.atomic&&positiveSemanticEvidence(s));
      const wanted=clean(f.label).match(/\b(?:[A-Z][A-Z0-9]{2,8}|[\p{L}\p{N}+#.]+\s+(?:system|platform|application|workflow|process|model))\b/gu)||[];
      for(const source of candidates){
        if(wanted.some(term=>!generic.test(term)&&containsPhrase(source.text,term)))evidence.push(source);
      }
    }
    sources.push(...evidence);
    return {...f,status:evidence.length?'supported component':'unverified',evidence:dedupeEvidence(evidence.map(sourceEvidence),2)};
  });
  return {facets:details,evidence:dedupeEvidence(sources.map(sourceEvidence)),hasEvidence:sources.length>0};
}

// Human-language scope is handled outside semantic AI. Only the dedicated
// human-language fields are examined; no language is inferred from CV prose.
const languageModifiers=/\b(?:strong|excellent|good|fluent|fluency|native|proficient|proficiency|advanced|basic|beginner|intermediate|conversational|spoken|speaking|written|oral|verbal|reading|writing|language|level|required|in|and|skills|communication)\b/giu;
const highLevel=/\b(?:strong|excellent|fluent|fluency|native|proficient|proficiency|advanced)\b/iu;
const oral=/\b(?:spoken|speaking|oral|verbal)\b/iu;
const written=/\b(?:written|writing)\b/iu;
const lowLevel=/\b(?:basic|beginner|intermediate|conversational|limited|learning)\b/iu;
function languageName(value){return clean(value).replace(languageModifiers,' ').replace(/[^\p{L}\p{N} ]/gu,' ').replace(/\s+/g,' ').trim();}
export function assessHumanLanguage(req,profile) {
  const clauses=requirementFacets(req), requested=clauses.find(f=>f.kind==='language')?.label||req.requirement;
  const name=languageName(requested);
  if(!name||/\b(?:or|either)\b/iu.test(name))return null;
  const possible=list(profile.skills?.humanLanguages).map((value,index)=>({value,index})).filter(({value})=>
    !/\b(?:no|not|never|without|learning|unverified)\b/iu.test(value)&&
    !list(profile.skills?.uncertain).some(u=>skillEquivalent(u,value)||skillEquivalent(languageName(u),name))&&
    textKey(languageName(value))===textKey(name));
  if(!possible.length)return null;
  const provesLevel=value=>{
    if(/\bnative\b/iu.test(requested))return /\bnative\b/iu.test(value)&&!lowLevel.test(value);
    if(/\b(?:fluent|fluency)\b/iu.test(requested))return /\b(?:native|fluent|fluency)\b/iu.test(value)&&!lowLevel.test(value);
    if(highLevel.test(requested))return highLevel.test(value)&&!lowLevel.test(value);
    if(/\bgood\b/iu.test(requested))return (highLevel.test(value)||/\bgood\b/iu.test(value))&&!lowLevel.test(value);
    return true;
  };
  const provesMode=value=>(!oral.test(requested)||oral.test(value))&&(!written.test(requested)||written.test(value));
  const isLowerRequested=lowLevel.test(requested);
  const matching=possible.find(({value})=>provesLevel(value)&&provesMode(value)&&(!isLowerRequested||textKey(value)===textKey(requested)||highLevel.test(value)));
  const entry=matching||possible[0];
  const evidence={sourceType:'skill',sourceId:'humanLanguages',sourceTitle:'Human language',field:'skills.humanLanguages.'+entry.index,text:entry.value};
  return {confirmed:Boolean(matching),evidence:[evidence],facets:clauses.map(f=>({...f,status:f.kind==='language'?(matching?'supported component':'unverified'):'unverified',evidence:f.kind==='language'?[evidence]:[]}))};
}
