import { getCanonicalSkillSet, validateClaimAgainstProfile, containsPhrase, normalizeText } from './truthLock.js';
export function extractSkillMentionsFromText(text, profile) {
  return [...getCanonicalSkillSet(profile)].filter(term=>containsPhrase(text,term));
}
export function validateClaim(profile,claim) {
  const text=typeof claim==='string'?claim:claim?.text||'';
  const result=validateClaimAgainstProfile(profile,text);
  const mentionedSkills=extractSkillMentionsFromText(text,profile);
  return {...result,id:typeof claim==='object'?claim?.id:undefined,text,mentionedSkills,unsupportedSkillMentions:result.supported?[]:mentionedSkills};
}
export function validateClaims(profile,claims) {
  const results=(claims||[]).map(claim=>validateClaim(profile,claim));
  return {results,allSupported:results.every(r=>r.supported),anyUnsupported:results.some(r=>!r.supported)};
}
export function validateTextAgainstProfile(profile,text) {
  const result=validateClaimAgainstProfile(profile,text);
  const mentions=extractSkillMentionsFromText(text,profile);
  return {mentions,supported:result.supported?mentions:[],unsupported:result.supported?[]:[text],safe:result.supported,normalizedText:normalizeText(text)};
}
