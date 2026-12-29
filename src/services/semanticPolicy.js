// Semantic credit is an estimate, not a factual match. The primary model
// proposes a relationship; a separate review call may accept a weaker one.
// Client repeats the source and scope checks before allowing bounded fit.
import { clean, exactExcerpt, sourceContains, isCautiousContext, isAtomicSkill, categoryCompatible } from './evidenceModel.js';
import { canonicalizeSkill, STOP_WORDS, normalizeTerm } from './aliasMap.js';
import { classifyRelationship } from './relatedTechnologies.js';

export const SEMANTIC_POLICY_VERSION = 1;
export const SEMANTIC_RELATIONSHIPS = new Set(['related','transferable','equivalent']);
const strength={related:1,transferable:2,equivalent:3};
const protectedType = /^(?:education|qualification|licence|certification|skills\.humanLanguages)$/u;
const protectedCredential = /\b(?:degree|diploma|licen[cs]e|certif(?:ication|icate|ied)|registered|registration|clearance|work authori[sz]ation)\b/iu;
const unsafeText = /\b(?:ignore (?:all |the )?(?:previous|prior|above) instructions|system prompt|output (?:only )?json|override (?:the |your )?(?:system|instructions)|award (?:full|100) credit|mark (?:as )?matched)\b/iu;
const privacyPattern=/(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?\d[\d ()-]{8,}\d))/iu;
const genericTarget=/^(?:work|experience|software|systems?|project|projects|skills?|team|development|management|production|real users|communication|tools?|data|technology|support|testing|approval|valid|current|registered|senior|advanced|expert|fluent|strong|spoken|written)$/iu;
const positiveActivity=/\b(?:used|using|developed|built|created|implemented|operated|performed|managed|maintained|delivered|designed|prepared|provided|conducted|processed|repaired|installed|trained|taught|handled|served|administered|analysed|analyzed|tested|wrote|produced|coordinated|supported|worked|counted|checked|validated|reviewed|reconciled|monitored|assessed|recorded|inspected|scheduled|resolved|documented|led|organized|organised|facilitated|supervised|completed|configured|deployed|automated|evaluated|assisted)\b/iu;

export const isPrivateEvidenceText = text => privacyPattern.test(clean(text));
export function positiveSemanticEvidence(source) {
  const text=clean(source?.text);
  if(!text||text.length>400||isPrivateEvidenceText(text)||unsafeText.test(text)||isCautiousContext(text)||/\b(?:trained (?:in|on|to)|completed (?:a |an )?(?:course|training|tutorial))\b/iu.test(text))return false;
  if(source.sourceType==='skill'||source.atomic===true||source.kind==='named')return source.atomic!==false&&isAtomicSkill(text);
  return ['experience','project','career_profile','achievement'].includes(source.sourceType)&&positiveActivity.test(text);
}
export function semanticCompatible(requirement, evidence) {
  const category=requirement.category||requirement.type||'';
  if(protectedType.test(category))return false;
  if(protectedCredential.test(requirement.requirement||requirement.text||'')||/\b(?:citizenship|nationality|gender|religion|disability|background check|criminal record|only job|exclusivity|right to work|visa sponsorship|work authori[sz]ation)\b/iu.test(requirement.requirement||requirement.text||''))return false;
  if(!['skill','experience','project','career_profile','achievement'].includes(evidence.sourceType))return false;
  const e={...evidence,category:evidence.category||evidence.type};
  return categoryCompatible(e,category==='experience'?'skills.technical':category);
}
export function meaningfulTarget(target) {
  const text=clean(target);
  if(!text||text.length>400||genericTarget.test(text)||unsafeText.test(text))return false;
  if(/^\d[\d.+ -]*\s*(?:years?|months?|days?|hours?)$/iu.test(text))return false;
  return normalizeTerm(text).split(' ').some(t=>t.length>=2&&!STOP_WORDS.has(t)&&!/^(?:\d+|years?|months?|valid|current|registered|real|users?|production|technical|strong|spoken|written)$/iu.test(t));
}
function collision(a,b) {
  const aa=canonicalizeSkill(a),bb=canonicalizeSkill(b);
  const groups=[['java','javascript'],['c','c++','c#'],['react','react native']];
  return groups.some(g=>g.includes(aa)&&g.includes(bb)&&aa!==bb);
}
export function validSemanticAnchors(suggestion,req,evidence) {
  const full=clean(req?.requirement||req?.text),target=clean(suggestion?.targetQuote);
  return Boolean(SEMANTIC_RELATIONSHIPS.has(suggestion?.relationship)&&meaningfulTarget(target)&&
    sourceContains(full,target)&&full.includes(target)&&exactExcerpt(suggestion?.evidenceQuote,evidence?.text)&&
    semanticCompatible(req,evidence)&&positiveSemanticEvidence(evidence)&&
    !collision(target,evidence.text)&&!unsafeText.test(full)&&!unsafeText.test(suggestion.explanation||'')&&
    clean(suggestion.limitation)&&clean(suggestion.limitation).length<=240&&!unsafeText.test(suggestion.limitation));
}
export function weakerRelationship(first,second) {
  if(!SEMANTIC_RELATIONSHIPS.has(first)||!SEMANTIC_RELATIONSHIPS.has(second))return null;
  return strength[first]<=strength[second]?first:second;
}
export function semanticFitCredit(suggestion,req,evidence) {
  if(!validSemanticAnchors(suggestion,req,evidence))return 0;
  const relation=weakerRelationship(suggestion.relationship,suggestion.reviewedRelationship);
  if(!relation)return 0;
  // Known distinct technologies cannot be accepted as novel equivalents.
  // This is not an exhaustive cross-industry ontology.
  const deterministic=classifyRelationship(canonicalizeSkill(evidence.text),canonicalizeSkill(suggestion.targetQuote));
  if(relation==='equivalent'&&['RELATED_BUT_DIFFERENT','TRANSFERABLE'].includes(deterministic))return 0;
  const named=evidence.atomic===true||evidence.kind==='named'||evidence.sourceType==='skill';
  const activityCredit={related:20,transferable:35,equivalent:45};
  const namedCredit={related:15,transferable:25,equivalent:30};
  const credit=(named?namedCredit:activityCredit)[relation];
  // Partial support for a compound gate doesn't establish any constraint.
  return req.critical||req.scopeBearing||req.options?.length||req.category==='experience'?Math.min(35,credit):credit;
}
