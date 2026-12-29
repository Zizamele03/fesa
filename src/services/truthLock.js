import { canonicalizeSkill, normalizeTerm } from './aliasMap.js';
import { buildSources, containsPhrase, explicitSkillEvidence, contextualSkillEvidence, sourceEvidence, exactExcerpt } from './evidenceModel.js';

export const normalizeText = normalizeTerm;
export { containsPhrase };

export function getCanonicalSkillSet(profile) {
  return new Set(buildSources(profile).filter(s=>s.atomic).map(s=>canonicalizeSkill(s.text)));
}
export function getProfileTextSources(profile) {
  return buildSources(profile).map(sourceEvidence);
}
export function findEvidenceForSkill(profile, skillName) {
  return explicitSkillEvidence(profile, skillName).map(sourceEvidence).slice(0,4);
}
export function findEvidenceForAnySkill(profile, skillNames) {
  const seen = new Map();
  for (const term of skillNames) for (const e of findEvidenceForSkill(profile,term)) seen.set(e.field,e);
  return [...seen.values()].slice(0,4);
}
export function validateClaimAgainstProfile(profile, claim) {
  // Full source statements or explicit skill labels only; never arbitrary
  // overlapping tokens, or concatenation across unrelated records.
  const evidence = [...explicitSkillEvidence(profile,claim), ...contextualSkillEvidence(profile,claim)]
    .filter(s => s.atomic || exactExcerpt(claim,s.text));
  const exact = buildSources(profile).filter(s=>s.sourceType !== 'skill' && exactExcerpt(claim,s.text));
  const unique = new Map([...evidence,...exact].map(s=>[s.field,sourceEvidence(s)]));
  return {claim,supported:unique.size>0,evidence:[...unique.values()],
    reason:unique.size ? 'Direct wording in the Career Profile' : 'No complete supporting statement; user review required'};
}
export function validateClaims(profile, claims) {
  return claims.map(claim => validateClaimAgainstProfile(profile,claim));
}
export const TRUTH_LOCK_RULES = Object.freeze({
  NO_EVIDENCE_NO_CLAIM:true, SEMANTIC_SIMILARITY_IS_NOT_PROOF:true, AI_CANNOT_CREATE_EVIDENCE:true,
  GENERATED_CLAIMS_MUST_BE_TRACEABLE:true, UNSUPPORTED_SKILLS_MUST_BE_FLAGGED:true,
  DO_NOT_UPGRADE_RELATED_SKILLS:true, PRESERVE_UNCERTAINTY:true, NO_HALLUCINATED_EXPERIENCE:true,
  NO_FALSE_QUALIFICATION_CLAIMS:true, MISSING_REQUIREMENTS_REMAIN_VISIBLE:true,
});
