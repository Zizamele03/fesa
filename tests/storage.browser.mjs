/**
 * Real IndexedDB integration test in an isolated fresh Chromium profile and
 * ephemeral localhost origin. Never serves at the user's normal Vite origin.
 * CHROMIUM_PATH may point to Chrome, Chromium, or Edge.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fixture = `<!doctype html><html><body><pre id="result">RUNNING</pre>
<script type="module">
import { runTransaction, STORES, clearLocalData } from '/src/services/indexedDb.js';
import { createApplication, getApplication, updateApplication, listApplications, deleteApplication } from '/src/services/applicationStore.js';
import { saveProfile, loadProfile, loadProfileRecord, profileRevision } from '/src/services/careerProfileStore.js';
import { saveSettings, getSettings } from '/src/services/settingsStore.js';
const check = (condition, message) => { if (!condition) throw new Error(message); };
try {
  await clearLocalData();
  // A pre-patch saved record with no revision stays readable.
  await runTransaction(STORES.APPLICATIONS, 'readwrite', (store) => store.put({
    id: 'legacy', company: 'Legacy', jobTitle: 'Old role', createdAt: '2020-01-01', updatedAt: '2020-01-01',
  }));
  const legacy = await updateApplication('legacy', { jobTitle: 'Updated' }, { expectedRevision: 0 });
  check(legacy.revision === 1 && legacy.createdAt === '2020-01-01', 'legacy revision migration failed');
  const a = await createApplication({ company: 'Alpha', jobTitle: 'Role A' });
  const b = await createApplication({ company: 'Beta', jobTitle: 'Role B' });
  await Promise.all([
    updateApplication(a.id, { generatedResume: { summary: 'resume A' } }),
    updateApplication(a.id, { coverLetter: { opening: 'letter A' } }),
  ]);
  const saved = await getApplication(a.id);
  check(saved.generatedResume.summary === 'resume A' && saved.coverLetter.opening === 'letter A', 'concurrent update lost a field');
  check(saved.revision === 2, 'revision not incremented atomically');
  check((await getApplication(b.id)).generatedResume === undefined, 'wrong application updated');
  const conflict = await Promise.allSettled([
    updateApplication(a.id, { test: 'first' }, { expectedRevision: 2 }),
    updateApplication(a.id, { test: 'second' }, { expectedRevision: 2 }),
  ]);
  check(conflict.filter((x) => x.status === 'fulfilled').length === 1, 'stale writer was not rejected');
  await deleteApplication(b.id);
  let rejected = false;
  try { await updateApplication(b.id, { jobTitle: 'do not recreate' }); } catch { rejected = true; }
  check(rejected, 'deleted application was recreated');
  check((await listApplications()).length === 2, 'application count mismatch');
  await saveProfile({ schemaVersion: 1, personal: { fullName: 'Synthetic' } });
  const oldRevision = profileRevision(await loadProfileRecord());
  await saveProfile({ schemaVersion: 1, personal: { fullName: 'Edited synthetic' } });
  check(profileRevision(await loadProfileRecord()) !== oldRevision, 'profile revisions did not change');
  let profileConflict = false;
  try { await saveProfile({ personal: { fullName: 'Stale' } }, { expectedRevision: oldRevision }); }
  catch { profileConflict = true; }
  check(profileConflict, 'stale profile writer was not rejected');
  check((await loadProfile()).personal.fullName === 'Edited synthetic', 'profile edit lost');
  await saveSettings({ test: true });
  await clearLocalData();
  check((await listApplications()).length === 0, 'applications not cleared');
  check(await loadProfile() === null, 'profile not cleared');
  check(await getSettings() === null, 'settings not cleared');
  document.getElementById('result').textContent = 'FESA_STORAGE_PASS';
} catch (error) {
  document.getElementById('result').textContent = 'FESA_STORAGE_FAIL: ' + error.message;
}
await fetch('/result', { method: 'POST', body: document.getElementById('result').textContent });
</script></body></html>`;
const allowed = new Set(['/src/services/indexedDb.js', '/src/services/applicationStore.js', '/src/services/careerProfileStore.js', '/src/services/settingsStore.js']);
let completeResult;
const browserResult = new Promise((resolve) => { completeResult = resolve; });
const server = createServer(async (req, res) => {
  if (req.url === '/result' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2048) { res.writeHead(413); res.end(); return; }
    }
    res.writeHead(200); res.end('ok');
    completeResult(body);
  } else if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(fixture);
  } else if (allowed.has(req.url)) {
    try {
      const code = await readFile(new URL('..' + req.url, import.meta.url));
      res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(code);
    } catch { res.writeHead(404); res.end(); }
  } else { res.writeHead(404); res.end(); }
});
const profile = await mkdtemp(join(tmpdir(), 'fesa-storage-test-'));
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = process.env.CHROMIUM_PATH || 'chromium';
  const args = [
    '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    `--user-data-dir=${profile}`, '--remote-debugging-port=0',
    ...(process.env.FESA_CHROMIUM_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
    url,
  ];
  const child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  let timer;
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000); });
  const exited = new Promise((resolve, reject) => {
    child.on('error', (err) => reject(new Error(`Could not start Chromium; set CHROMIUM_PATH. ${err.message}`)));
    child.on('close', (code) => resolve(`Chromium exited before test finished (code ${code}): ${stderr}`));
  });
  try {
    const result = await Promise.race([
      browserResult,
      exited,
      new Promise((resolve) => { timer = setTimeout(() => resolve('Chromium storage test timed out.'), 40000); }),
    ]);
    assert.equal(result, 'FESA_STORAGE_PASS', result);
  } finally {
    clearTimeout(timer);
    child.kill();
    await exited.catch(() => {});
  }
  console.log('Real Chromium IndexedDB integration: PASS (old records, parallel writes, revision conflicts, deletion, profile revisions, atomic clearing).');
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
