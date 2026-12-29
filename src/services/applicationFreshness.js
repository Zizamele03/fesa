import { MATCH_VERSION } from './matchEngine.js';
import { TRUTH_LOCK_VERSION } from './documentEvidence.js';
export function matchNeedsRefresh(application, revision) {
  return application.matchAnalysis?.schemaVersion !== MATCH_VERSION || !revision || application.matchProfileRevision !== revision;
}

// Legacy records are not silently treated as current. Existing documents are
// retained, but export requires an explicit regeneration from tracked inputs.
export function documentNeedsRefresh(application, kind, revision) {
  const field = kind === 'resume' ? 'generatedResume' : 'coverLetter';
  const flag = kind === 'resume' ? 'resumeNeedsReview' : 'letterNeedsReview';
  const source = kind === 'resume' ? 'resumeProfileRevision' : 'letterProfileRevision';
  return Boolean(application[field]) && Boolean(
    matchNeedsRefresh(application,revision) || application[flag] || !revision || application[source] !== revision ||
    (application[field]?.truthLockVersion !== TRUTH_LOCK_VERSION && !application[field]?.userReviewed) ||
    (application[field]?.userEdited && !application[field]?.userReviewed)
  );
}
