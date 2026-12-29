import { profileForGeneration, matchForGeneration } from './aiProfileData.js';

export async function generateResume({
  profile,
  jobAnalysis,
  matchAnalysis,
  userAttestedSkills = [],
}) {
  let response;
  try {
    response = await fetch('/api/resume/generate', {
      method: 'POST',
      signal: AbortSignal.timeout(135000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile: profileForGeneration(profile),
        jobAnalysis,
        matchAnalysis: matchForGeneration(matchAnalysis),
        userAttestedSkills: userAttestedSkills.map(({skill,category,requirementId})=>({skill,category,requirementId})),
      }),
    });
  } catch {
    const networkError = new Error(
      'Could not reach the server. Please check your connection and try again.',
    );
    networkError.retryable = true;
    throw networkError;
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Received an invalid response from the server.');
  }

  if (!response.ok || !data.success) {
    const error = new Error(data.error || 'Failed to generate resume.');
    error.retryable = Boolean(data.retryable);
    error.status = response.status;
    throw error;
  }

  return { ...data.resume, providerAdjustedCount: Number(data.adjustedCount)||0 };
}