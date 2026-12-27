import express from 'express';
import careerProfileRoutes from './routes/careerProfile.mjs';
import jobAnalysisRoutes from './routes/jobAnalysis.mjs';
import resumeRoutes from './routes/resume.mjs';
import coverLetterRoutes from './routes/coverLetter.mjs';
import matchAnalysisRoutes from './routes/matchAnalysis.mjs';
import { createApiBudget } from './middleware/apiBudget.mjs';

export function createApp(env = process.env) {
  const app = express();
  const allowedOrigin = env.CORS_ORIGIN || 'http://localhost:5173';
  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.vary('Origin');
    const origin = req.get('Origin');
    if (origin && origin !== allowedOrigin) {
      return res.status(403).json({ success: false, error: 'Origin not allowed.' });
    }
    if (origin) res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    if (req.method === 'POST' && !req.is('application/json')) {
      return res.status(415).json({ success: false, error: 'A JSON request body is required.' });
    }
    return next();
  });

  // Reject excessive requests before spending CPU parsing large bodies.
  app.use('/api', createApiBudget({ env }));
  app.use('/api', express.json({ limit: '1mb' }));
  app.get('/api/health', (_req, res) => res.json({ success: true }));
  app.use('/api/career-profile', careerProfileRoutes);
  app.use('/api/job-analysis', jobAnalysisRoutes);
  app.use('/api/resume', resumeRoutes);
  app.use('/api/cover-letter', coverLetterRoutes);
  app.use('/api/match', matchAnalysisRoutes);
  app.use('/api', (_req, res) => res.status(404).json({ success: false, error: 'API route not found.' }));

  // Express requires all four parameters on error handlers.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.type === 'entity.too.large' ? 413 : err.type === 'entity.parse.failed' ? 400 : 500;
    return res.status(status).json({
      success: false,
      error: status === 413 ? 'Request payload is too large.' :
        status === 400 ? 'Invalid JSON request.' : 'Internal server error.',
    });
  });
  return app;
}
