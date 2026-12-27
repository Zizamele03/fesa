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
