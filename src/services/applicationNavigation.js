// Keep existing routes and query parameter convention. Route state is never
// an authority for stored application content.
export const APPLICATION_STAGES = Object.freeze({
  job: '/job-analysis',
  match: '/match-analysis',
  documents: '/application-package',
});

export function applicationPath(stage, id) {
  const path = APPLICATION_STAGES[stage];
  if (!path || typeof id !== 'string' || !id.trim()) {
    throw new Error('A valid application and stage are required.');
  }
  return `${path}?applicationId=${encodeURIComponent(id)}`;
}

export function applicationIdFromLocation(search, state) {
  const params = new URLSearchParams(search);
  // An explicitly supplied ID, even an empty one, cannot fall back.
  const id = params.has('applicationId') ? params.get('applicationId') : state?.applicationId;
  return typeof id === 'string' && id.trim() ? id : null;
}

export function applicationStage(application) {
  if (application.generatedResume || application.coverLetter) return 'documents';
  if (application.matchAnalysis) return 'match';
  return 'job';
}

// Job metadata explicitly supplied by the user owns application identity;
// old AI-generated labels are not allowed to substitute a different employer.
export function applicationJobAnalysis(application) {
  if (!application.jobAnalysis) return null;
  return {
    ...application.jobAnalysis,
    job: {
      ...application.jobAnalysis.job,
      company: application.company || application.jobAnalysis.job?.company || '',
      title: application.jobTitle || application.jobAnalysis.job?.title || '',
    },
  };
}
