import express from 'express';
import { sendAiRouteError } from '../utils/aiRouteError.mjs';
import { validateResumeAgainstProfile } from '../../src/services/resumeTruthLock.js';
import { canAttestRequirement } from '../../src/services/evidenceModel.js';
import { generateTailoredResume } from '../services/resumeGenerator.mjs';

const router = express.Router();

const MAX_PAYLOAD_BYTES = 300000;

router.post('/generate', async (req, res) => {
  try {
    const { profile, jobAnalysis, matchAnalysis, userAttestedSkills } = req.body || {};

    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      return res.status(400).json({ success: false, error: 'Career Profile is required.' });
    }
    if (!jobAnalysis || typeof jobAnalysis !== 'object' || Array.isArray(jobAnalysis)) {
      return res.status(400).json({ success: false, error: 'Job Analysis is required.' });
    }

    const payloadSize = Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8');
    if (payloadSize > MAX_PAYLOAD_BYTES) {
      return res.status(413).json({ success: false, error: 'Request payload is too large.' });
    }

    // Sanitize user-attested skills: array of strings or { skill, context, category }.
    const cleanAttested = Array.isArray(userAttestedSkills)
      ? userAttestedSkills
          .map((s) => {
            if (typeof s === 'string') return null;
            if (!s || typeof s !== 'object') return null;
            const skill = String(s.skill || '').trim().slice(0, 200);
            if (!skill) return null;
            return {
              skill,
              context: '',
              requirementId: String(s.requirementId || '').trim().slice(0, 500),
              category: String(s.category || '').trim().slice(0, 100),
            };
          })
          .filter(s=>s && canAttestRequirement({category:s.category,requirement:s.skill}))
          .slice(0, 50)
      : [];

    const proposal = await generateTailoredResume({
      profile,
      jobAnalysis,
      matchAnalysis: matchAnalysis || null,
      userAttestedSkills: cleanAttested,
    });

    const {resume,violations}=validateResumeAgainstProfile(profile,proposal,{userAttestedSkills:cleanAttested,matchAnalysis});
    return res.status(200).json({ success: true, resume, adjustedCount: violations.length });
  } catch (error) {
    return sendAiRouteError(res, error, 'We could not generate your resume. Please try again.');
  }
});

export default router;