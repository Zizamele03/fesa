// Store reviewed suggestions only with the saved application, not a second
// database. No cross-profile cache or server-side cache. The key binds the
// current profile revision, exact posting identity, sent evidence, normalized
// requirements and policy version (including order and all scoped wording).
import { MATCH_VERSION } from './matchEngine.js';
import { SEMANTIC_POLICY_VERSION } from './semanticPolicy.js';
import { cacheJobKey } from './postingRequirements.js';

export async function semanticAssessmentKey({application,profileRevision,requirements,evidence}) {
  if(!profileRevision||!globalThis.crypto?.subtle)return null;
  const input=JSON.stringify([MATCH_VERSION,SEMANTIC_POLICY_VERSION,profileRevision,
    cacheJobKey({company:application.company,title:application.jobTitle,jobDescription:application.jobDescription}),
    requirements,evidence]);
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export function reusableSemanticAssessment(applications,key,revision) {
  if(!key||!revision)return null;
  const source=(Array.isArray(applications)?applications:[]).find(a=>
    a.matchProfileRevision===revision&&a.matchAnalysis?.schemaVersion===MATCH_VERSION&&
    a.semanticAssessment?.key===key&&a.semanticAssessment?.policyVersion===SEMANTIC_POLICY_VERSION&&
    a.semanticAssessment?.reviewComplete===true&&Array.isArray(a.semanticAssessment.suggestions));
  return source?.semanticAssessment||null;
}
export function completedSemanticAssessment(key,response) {
  if(!key||response?.aiAvailable===false||response?.reviewComplete!==true||!Array.isArray(response.suggestions))return null;
  return {key,policyVersion:SEMANTIC_POLICY_VERSION,reviewComplete:true,suggestions:response.suggestions.slice(0,80)};
}
