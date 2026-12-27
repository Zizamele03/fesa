import express from 'express';
import { sendAiRouteError } from '../utils/aiRouteError.mjs';
import { generateCoverLetter } from '../services/coverLetterGenerator.mjs';
import { validateCoverLetterRequest } from '../utils/coverLetterValidator.mjs';

const router = express.Router();

const MAX_PAYLOAD_BYTES = 200000;

router.post('/generate', async (req, res) => {
  try {
    const validation = validateCoverLetterRequest(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        error: validation.error,
      });
    }

    const payloadSize = Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8');
    if (payloadSize > MAX_PAYLOAD_BYTES) {
      return res.status(413).json({
        success: false,
        error: 'Request payload is too large.',
      });
    }

    const coverLetter = await generateCoverLetter(validation.values);

    return res.status(200).json({
      success: true,
      coverLetter,
    });
  } catch (error) {
    return sendAiRouteError(res, error, 'We could not generate your cover letter. Please try again.');
  }
});

export default router;