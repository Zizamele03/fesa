import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { applyApplicationPatch } from '../src/services/applicationStore.js';
import { applicationPath, applicationIdFromLocation, applicationStage, applicationJobAnalysis } from '../src/services/applicationNavigation.js';
import { documentNeedsRefresh, matchNeedsRefresh } from '../src/services/applicationFreshness.js';
import { getAttestedSkills, getRequirementId } from '../src/services/requirementReviewStore.js';
import { profileForGeneration } from '../src/services/aiProfileData.js';
import { profileRevision } from '../src/services/careerProfileStore.js';
import { createAiClient } from '../server/services/aiProvider.mjs';
import { createApp } from '../server/app.mjs';

test('application URLs encode and preserve the selected ID', () => {
  const id = 'example + & / #';
  const path = applicationPath('documents', id);
  assert.equal(applicationIdFromLocation(new URL(path, 'https://example.test').search, { applicationId: 'wrong' }), id);
  assert.equal(applicationIdFromLocation('', { applicationId: 'legacy' }), 'legacy');
  assert.equal(applicationIdFromLocation('?applicationId=', { applicationId: 'wrong' }), null);
  assert.equal(applicationIdFromLocation('', null), null);
  assert.throws(() => applicationPath('documents', ''));
});

test('application stage selects the appropriate saved step', () => {
  assert.equal(applicationStage({ jobAnalysis: {} }), 'job');
  assert.equal(applicationStage({ matchAnalysis: {} }), 'match');
  assert.equal(applicationStage({ generatedResume: {} }), 'documents');
});

test('explicit saved application identity overrides incorrect AI metadata', () => {
  const application = { company: 'Correct Co', jobTitle: 'Correct role', jobAnalysis: { job: { company: 'Wrong Co', title: 'Wrong role', location: 'Cape Town' }, summary: 'Original analysis' } };
  const result = applicationJobAnalysis(application);
  assert.deepEqual(result.job, { company: 'Correct Co', title: 'Correct role', location: 'Cape Town' });
  assert.equal(result.summary, 'Original analysis');
  assert.equal(application.jobAnalysis.job.company, 'Wrong Co');
});

test('atomic patch helper preserves ID, creation timestamp, unrelated fields and upgrades legacy revisions', () => {
  const original = { id: 'a', createdAt: '2020-01-01', coverLetter: { opening: 'original' } };
  const updated = applyApplicationPatch(original, 'a', { id: 'b', createdAt: 'oops', generatedResume: {} }, 0);
  assert.equal(updated.id, 'a');
  assert.equal(updated.createdAt, original.createdAt);
  assert.deepEqual(updated.coverLetter, original.coverLetter);
  assert.equal(updated.revision, 1);
  assert.throws(() => applyApplicationPatch(updated, 'a', {}, 0), /changed/);
  assert.throws(() => applyApplicationPatch(undefined, 'a', {}, 0), /not found/);
  assert.throws(() => applyApplicationPatch(updated, 'b', {}, 1), /not found/);
});

test('freshness rejects untracked data, stale profile revisions and revoked reviews', () => {
  const application = { matchAnalysis: {schemaVersion:4}, generatedResume: {truthLockVersion:2}, coverLetter: {truthLockVersion:2}, matchProfileRevision: 'x', resumeProfileRevision: 'x', letterProfileRevision: 'x' };
  assert.equal(matchNeedsRefresh(application, 'x'), false);
  assert.equal(matchNeedsRefresh(application, 'y'), true);
  assert.equal(matchNeedsRefresh({ matchAnalysis: {} }, 'x'), true);
  assert.equal(documentNeedsRefresh(application, 'resume', 'x'), false);
  assert.equal(documentNeedsRefresh({ ...application, resumeNeedsReview: true }, 'resume', 'x'), true);
  assert.equal(documentNeedsRefresh({ ...application, resumeNeedsReview: true }, 'letter', 'x'), false);
  assert.equal(documentNeedsRefresh({ generatedResume: {} }, 'resume', 'x'), true);
  assert.equal(documentNeedsRefresh(application, 'letter', 'y'), true);
  assert.equal(profileRevision(null), null);
  assert.equal(profileRevision({ updatedAt: 'legacy-date' }), 'legacy-date');
});

test('confirmation of a qualification or duration cannot become a resume skill', () => {
  const requirements = [
    { category: 'education', requirement: 'BSc', importance: 'required' },
    { category: 'experience', requirement: '5 years', importance: 'required' },
    { category: 'skills.tools', requirement: 'Excel', importance: 'required' },
  ];
  const reviews = Object.fromEntries(requirements.map((r) => [getRequirementId(r), { decision: 'confirmed' }]));
  assert.deepEqual(getAttestedSkills({ requirements }, reviews).map((r) => r.skill), ['Excel']);
});

test('generation excludes reference contacts, personal contact and credential URLs without mutating the profile', () => {
  const profile = {
    schemaVersion: 1,
    personal: { fullName: 'Synthetic candidate', email: 'private@example.test', phone: 'private' },
    projects: [{ name: 'Example', url: 'https://private.example.test' }],
    certifications: [{ name: 'Example', url: 'https://private.example.test', credentialId: 'private' }],
    references: [{ name: 'Private reference' }],
  };
  const result = profileForGeneration(profile);
  assert.deepEqual(result.personal, { fullName: 'Synthetic candidate' });
  assert.equal(result.references, undefined);
  assert.deepEqual(result.projects, [{ name: 'Example' }]);
  assert.deepEqual(result.certifications, [{ name: 'Example' }]);
  assert.equal(profile.projects[0].url, 'https://private.example.test');
});

const env = {
  AI_API_KEY: 'synthetic-test-key',
  AI_API_ENDPOINT: 'https://example.test/v1',
  AI_MODEL: 'primary',
  AI_FALLBACK_MODEL: 'fallback',
};

test('provider uses configured fallback on quota without logging provider error text', async () => {
  const models = [];
  const complete = createAiClient({ env, fetchImpl: async (_url, request) => {
    const model = JSON.parse(request.body).model;
    models.push(model);
    if (model === 'primary') return new Response('PRIVATE RESPONSE', { status: 429 });
    return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
  } });
  assert.equal(await complete({ messages: [] }), '{"ok":true}');
  assert.deepEqual(models, ['primary', 'fallback']);
});

test('long quota retry is not awaited and provider response is not exposed', async () => {
  let count = 0;
  const complete = createAiClient({ env: { ...env, AI_FALLBACK_MODEL: '' },
    sleep: async () => assert.fail('Should not wait on a long retry-after'),
    fetchImpl: async () => { count += 1; return new Response('SECRET_BODY', { status: 429, headers: { 'retry-after': '300' } }); },
  });
  await assert.rejects(complete({ messages: [] }), (err) => err.status === 429 && !err.message.includes('SECRET_BODY'));
  assert.equal(count, 1);
});

test('provider quota and retry cap prevents unbounded requests', async () => {
  let count = 0;
  const complete = createAiClient({
    env,
    sleep: async () => {},
    fetchImpl: async () => { count += 1; return new Response('', { status: 429 }); },
  });
  await assert.rejects(complete({ messages: [] }), { status: 429 });
  assert.ok(count <= 3);
});

test('provider request timeout is bounded and classified as a timeout', async () => {
  const complete = createAiClient({
    env: { ...env, AI_TIMEOUT_MS: '1000', AI_ATTEMPT_TIMEOUT_MS: '500', AI_FALLBACK_MODEL: '' },
    fetchImpl: (_url, { signal }) => new Promise((_, reject) => {
      const keepAlive = setTimeout(() => reject(new Error('timeout test failed')), 2000);
      signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(signal.reason); }, { once: true });
    }),
  });
  const start = Date.now();
  await assert.rejects(complete({ messages: [] }), { status: 504 });
  assert.ok(Date.now() - start < 1900);
});

test('provider concurrency is bounded and recovers after completion', async () => {
  let release;
  const complete = createAiClient({ env: { ...env, AI_MAX_CONCURRENT: '1' },
    fetchImpl: () => new Promise((resolve) => { release = () => resolve(Response.json({ choices: [{ message: { content: 'ok' } }] })); }),
  });
  const first = complete({ messages: [] });
  await assert.rejects(complete({ messages: [] }), { status: 503 });
  release();
  assert.equal(await first, 'ok');
  const second = complete({ messages: [] });
  release();
  assert.equal(await second, 'ok');
});

async function withServer(config, run) {
  const server = createApp(config).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await run(base); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('HTTP health, origin, JSON validation, body budget, 404 and per-client quota', async () => {
  await withServer({ CORS_ORIGIN: 'https://fesa.test', API_REQUESTS_PER_MINUTE: '3', API_REQUESTS_PER_DAY: '100' }, async (base) => {
    const route = base + '/api/job-analysis/analyze';
    assert.equal((await fetch(base + '/api/health')).status, 200);
    assert.equal((await fetch(base + '/api/unknown')).status, 404);
    const origin = await fetch(route, { method: 'POST', headers: { Origin: 'https://evil.test', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(origin.status, 403);
    const preflight = await fetch(route, { method: 'OPTIONS', headers: { Origin: 'https://fesa.test' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://fesa.test');
    assert.equal((await fetch(route, { method: 'POST', body: '{}' })).status, 415);
    const post = (body) => fetch(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    const malformed = await post('{bad');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.headers.get('cache-control'), 'no-store');
    assert.equal((await post(JSON.stringify({ x: 'a'.repeat(1100000) }))).status, 413);
    assert.equal((await post('{}')).status, 400);
    const limited = await post('{}');
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get('retry-after'));
  });
});

test('global daily request budget applies across API clients', async () => {
  await withServer({ API_REQUESTS_PER_MINUTE: '50', API_REQUESTS_PER_DAY: '1' }, async (base) => {
    const post = () => fetch(base + '/api/job-analysis/analyze', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal((await post()).status, 400);
    const result = await post();
    assert.equal(result.status, 429);
    assert.match((await result.json()).error, /daily/);
  });
});


test('all five AI API routes integrate with an isolated mock provider; no external API key or call', async () => {
  const replies = [
    { personal: { fullName: 'Synthetic Candidate' }, skills: { tools: ['Excel'] }, professionalSummary: 'Used Excel' },
    { job: { company: 'Wrong AI Company', title: 'Wrong AI Title' }, summary: 'Use Excel', requiredSkills: { tools: ['Excel'] } },
    { suggestions: [{ requirementId: 'r1', evidenceId: 'e1', targetQuote:'Excel', evidenceQuote:'Spreadsheet', relationship: 'related', explanation: 'Some shared capability', limitation:'Excel specifically is not established.' }] },
    { reviews:[{id:'s1',relationship:'related'}] },
    { contact: { fullName: 'Synthetic Candidate' }, summary: 'Used Excel', skillGroups: [{ label: 'Tools', items: ['Excel'] }] },
    { greeting: 'Dear hiring team', opening: 'I am applying.', body: ['I used Excel.'], closing: 'Thank you.', signoff: 'Synthetic Candidate' },
    'NOT_JSON',
  ];
  const provider = createServer(async (req, res) => {
    for await (const chunk of req) { void chunk; }
    const reply = replies.shift();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }] }));
  }).listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const mockEnv = {
    AI_API_KEY: 'mock-key-only', AI_API_ENDPOINT: `http://127.0.0.1:${provider.address().port}/v1`,
    AI_MODEL: 'mock-model', AI_FALLBACK_MODEL: '',
  };
  const previous = Object.fromEntries(Object.keys(mockEnv).map((key) => [key, process.env[key]]));
  Object.assign(process.env, mockEnv);
  try {
    await withServer({ API_REQUESTS_PER_MINUTE: '50', API_REQUESTS_PER_DAY: '50' }, async (base) => {
      const post = async (path, data) => {
        const response = await fetch(base + path, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
        });
        assert.equal(response.status, 200, path);
        return response.json();
      };
      const { profile } = await post('/api/career-profile/extract', { resumeText: 'Synthetic Candidate; Used Excel' });
      assert.equal(profile.personal.fullName, 'Synthetic Candidate');
      const { analysis } = await post('/api/job-analysis/analyze', { company: 'Correct Co', title: 'Correct Job', jobDescription: 'Use Excel' });
      assert.equal(analysis.job.company, 'Correct Co');
      assert.equal(analysis.job.title, 'Correct Job');
      const matchRequest = { requirements: [{ id: 'r1', text: 'Excel', type:'skills.tools' }], evidence: [{ id: 'e1', text: 'Spreadsheet', sourceType:'skill', kind:'named',type:'tools' }] };
      const match = await post('/api/match/suggest-relationships', matchRequest);
      assert.equal(match.suggestions.length, 1);
      assert.equal(match.suggestions[0].reviewedRelationship,'related');
      assert.equal(match.reviewComplete,true);
      const resume = await post('/api/resume/generate', { profile, jobAnalysis: analysis });
      assert.equal(resume.resume.summary, 'Used Excel');
      const letter = await post('/api/cover-letter/generate', { profile, jobAnalysis: analysis, company: 'Correct Co', jobTitle: 'Correct Job' });
      assert.match(letter.coverLetter.body.join(' '), /Excel/);
      assert.equal(letter.coverLetter.truthLockVersion,2);
      assert.equal(resume.resume.truthLockVersion,2);
      const malformed = await post('/api/match/suggest-relationships', matchRequest);
      assert.equal(malformed.aiAvailable, false);
      assert.equal(replies.length, 0);
    });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await new Promise((resolve) => provider.close(resolve));
  }
});
