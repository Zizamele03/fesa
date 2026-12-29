// Generation needs professional facts, not references or private contact data.
// Contact details are restored locally from the Career Profile by Truth Lock.
function omitFields(record, fields) {
  const copy = { ...record };
  for (const field of fields) delete copy[field];
  return copy;
}

export function profileForGeneration(profile) {
  return {
    schemaVersion: profile.schemaVersion,
    personal: { fullName: profile.personal?.fullName || '' },
    professionalSummary: profile.professionalSummary,
    education: profile.education,
    experience: profile.experience,
    projects: (profile.projects || []).map((project) => omitFields(project, ['url'])),
    skills: profile.skills,
    certifications: (profile.certifications || []).map((cert) => omitFields(cert, ['url', 'credentialId'])),
    achievements: profile.achievements,
  };
}

// Generation need not receive review notes, repeated evidence arrays, AI
// suggestions, eligibility text or fit hints. The profile remains the factual
// authority. Retain only the confirmed labels and gaps used for prioritizing.
export function matchForGeneration(match) {
  if(!match)return null;
  const requirements=(Array.isArray(match.requirements)?match.requirements:[])
    .filter(r=>r.status==='matched'&&r.applicable!==false)
    .map(r=>({requirement:r.matchedAlternative||r.requirement,status:'matched',applicable:true}));
  return {
    schemaVersion:match.schemaVersion,
    overallScore:match.overallScore,
    breakdown:match.breakdown,
    requirements,
    strongMatches:requirements.slice(0,8),
    missingRequirements:(Array.isArray(match.missingRequirements)?match.missingRequirements:[])
      .filter(r=>r.applicable!==false).map(r=>({requirement:r.requirement})),
  };
}
