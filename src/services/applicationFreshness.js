export function matchNeedsRefresh(application, revision) {
  return !application.matchAnalysis || !revision || application.matchProfileRevision !== revision;
}

// Legacy records are not silently treated as current. Existing documents are
// retained, but export requires an explicit regeneration from tracked inputs.
export function documentNeedsRefresh(application, kind, revision) {
  const field = kind === 'resume' ? 'generatedResume' : 'coverLetter';
  const flag = kind === 'resume' ? 'resumeNeedsReview' : 'letterNeedsReview';
  const source = kind === 'resume' ? 'resumeProfileRevision' : 'letterProfileRevision';
  return Boolean(application[field]) && (
    application[flag] || !revision || application[source] !== revision
  );
}
