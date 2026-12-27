export function sendAiRouteError(res, error, fallback) {
  if (error?.status === 429 || error?.status === 503) {
    return res.status(503).json({ success: false, retryable: true, error: 'The AI service is busy or has reached its quota. Please try again later.' });
  }
  if (error?.status === 504) {
    return res.status(504).json({ success: false, retryable: true, error: 'The AI service timed out. Please try again.' });
  }
  return res.status(500).json({ success: false, error: fallback });
}
