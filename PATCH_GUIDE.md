# Fesa Phase 1 — Foundation, Reliability & Security
## Patch 01 — version 0.1.0

**Base:** the original Fesa codebase supplied as fesa.zip on 27 December 2026.
**Delivery:** complete files, not text snippets. No dependencies added or removed. No database-version bump or destructive migration. No actual .env, .git, node_modules, dist, or real candidate records are included.

### Important before applying

1. Save or commit your current local code changes and back up existing Career Profile JSON and important generated documents. If you have changed any affected files since uploading the ZIP, compare them before overwriting.
2. Close other Fesa browser tabs and stop both development servers.
3. Extract this archive. It contains a **fesa/** folder with only NEW and REPLACEMENT files. Copy the **contents of this folder** into your existing Fesa project root (the folder containing package.json), merging folders and replacing files when prompted. Do not create a nested fesa/fesa directory. Do not delete files missing from the patch.
4. Keep your current private .env intact. The supplied .env.example is only a documented template. Add the new optional limit/timeout/fallback variables from it if you want to customize defaults. If you use Gemini or another provider, keep the endpoint/model that already works for you.
5. Rotate any API keys included in the earlier shared .env. Check your Git index before committing.

### Clean up the Git index

Run in the existing project root in PowerShell, after preserving your current work. The repository audit found 262 tracked files under node_modules even though it was ignored. This command removes generated files from the index, **not from your local machine**:

```powershell
git status --short
git rm -r --cached --ignore-unmatch node_modules dist
git ls-files .env
git status --short
```

If the .env check returns a path, remove it from the Git index using `git rm --cached -- .env` and rotate the affected keys. If a key was ever committed previously, deleting the current file does not remove it from history; review Git history separately before any history rewrite. Never share .env, actual resumes, node_modules or .git in another patch archive.

### Install and test

No dependencies changed. If existing Windows node_modules works, you can keep it. For a clean dependency installation, use `npm ci` in your local root with access to npm. Do not delete package-lock.json merely because the audit environment lacked Linux native bindings.

```powershell
npm run lint
npm run test:foundation
npm test
npm run build
```

Optional real IndexedDB test (uses a separate random localhost origin and temporary browser profile; no production/local Fesa data):

```powershell
$env:CHROMIUM_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
npm run test:storage-browser
```

Adjust the path to an existing Chrome/Chromium/Edge executable. If you don't have a compatible browser executable, perform the manual storage checklist below instead.

### Launch locally

Terminal 1:

```powershell
npm run server
```

Terminal 2:

```powershell
npm run dev
```

Use http://localhost:5173 (CORS_ORIGIN matches this). API backend defaults to 127.0.0.1:4000; localhost:4000/api/health or localhost:5173/api/health should return success without an AI call. If you use another frontend URL/backend port, update your configuration consistently.

### What changed

- Stable application IDs in existing route URLs; load actual IndexedDB records. Missing/deleted/invalid IDs show a recovery state, never a different or most-recent application. Dashboard has all saved applications with open and delete actions.
- Application records and Career Profile writes use transactions with optimistic revisions. No silent writing over another tab's changes. Legacy IDs/records retained. The database name and version remain FesaDB v2.
- Profile edits queue saves; save/load failures are surfaced. New job analysis stays in memory for retry if saving fails rather than repeating AI work. Manual profile creation supported. Resume extraction preview can be redacted before AI extraction, and replacing an upload clears old text.
- Saved matches and generated documents link to a profile revision; rerunning matching clears earlier requirement review selections and marks existing documents stale. Revoked or revised review marks documents stale. Existing documents remain viewable/editable. Old records without tracked revisions require a fresh match before new AI generation. For stale or pre-patch documents, regenerate or explicitly approve a personally reviewed/edited copy after refreshing the match. Approval is your attestation, not independent AI verification. Existing documents are not deleted. Cancel/navigation guards protect unsaved document edits.
- Qualification/experience review items cannot become automatic skill attestations merely because the user selected Confirm; only skill-category items are eligible. Complete typed semantic and factual safeguards remain Phase 2.
- Correct user-provided company/title wins over any AI-extracted metadata. Resume export gets the same profile context as preview for section order (actual PDF fidelity remains Phase 3).
- API: explicit local server host, more consistent JSON/CORS/error status handling, basic process-local per-client/minute and global/day request budgets, capped provider concurrency, total/per-attempt timeouts, limited retries and same-provider fallback. Raw provider error bodies and parser messages are not logged. No exposed credentials, no third-party rate-limit package.
- Generation omits structured references, direct contact fields, project URL and certification URL/credential ID from the provider request; resume contact and credential/project links are sourced locally from the Career Profile. Free text may still contain sensitive information; review it before AI use.
- Dashboard includes a confirmed local-data clear action, which clears Fesa's three stores in a single transaction. It does not erase any data already sent to an AI provider. Close other tabs before use. Back up your data and important PDFs.
- Frontend and backend ESLint rules, health endpoint, readme and four-phase finishing roadmap; new regression suite and optional browser-storage test.

### Manual verification (use synthetic data or your own consented data)

- [ ] Existing profile opens with original education, experience, skills, URLs and references unchanged.
- [ ] Start a manual blank profile in a disposable browser profile; edit/save and refresh. Rapid edits are not lost.
- [ ] Upload PDF/DOCX. Change/redact extracted text before extraction. Replace file with invalid file; old text must not still be available for extraction. Existing extracted Profile remains until intentionally replaced.
- [ ] Create applications for two distinct employers. Dashboard shows both. Open each, refresh Job Analysis, run matching, refresh Match Analysis, return to Job Analysis, and reopen both. Confirm the same employer/role is selected throughout.
- [ ] Navigate to /application-package?applicationId=does-not-exist; no unrelated application's documents may appear.
- [ ] Save a resume and cover letter; refresh and reopen. Edit each; try navigating away without saving and confirm the warning. Check regeneration of edited documents requires confirmation.
- [ ] Rerun match after a profile edit, or change a reviewed requirement. Existing documents remain saved but flagged stale. Export disabled until regenerated or a copy intentionally reviewed/approved based on fresh match. Do not approve unsupported claims.
- [ ] Old saved documents before this patch are preserved and flagged untracked; refresh match and either regenerate or personally edit/review/approve before downloading.
- [ ] Open same record in two tabs; save in one then try saving stale data in the other; the latter should report a conflict, not erase newer work. Export in second tab should reject stale input.
- [ ] Test provider outage by stopping backend; errors are recoverable and prior saved state remains. Restart; job form retry works. Do not intentionally exhaust real API quotas.
- [ ] Confirm reference/contact privacy message before upload extraction; use editable preview to remove sensitive fields. No real reference data should be used in test fixtures.
- [ ] Delete one disposable application, verify unrelated app still exists. **Test Delete All on a disposable browser profile only**; it deliberately deletes local profile, applications and settings.
- [ ] Confirm desktop/mobile layout with existing styling, accessible keyboard navigation and review modal focus.

### Tests actually executed in the audit workspace

- Full lint with archived JavaScript dependencies and extended server configuration: PASS, zero errors.
- New Node foundation suite: **15/15 passed**, including real local HTTP requests and isolated mock-provider integration through the five AI routes. No live provider requests or actual candidate content.
- JavaScript/module syntax check: PASS.
- Existing full Vitest suite and Vite production build: attempted, blocked before compilation/testing by missing Linux Rolldown native binding (the uploaded dependency bundle was Windows-specific). Must run locally.
- Optional real IndexedDB browser test: attempted but could not launch Chromium — the execution environment did not have the actual browser binary. Run locally or perform manual checks. DOM/browser workflow, actual PDF output, live AI quality and dependency vulnerability scan remain unverified.

**This patch is not a public-launch approval.** In-memory API budgets reset on process restart and are not distributed, CORS is not authentication, free-provider quotas are not guaranteed, and privacy notice is not a comprehensive legal policy. Deployment protection and real beta validation remain Phase 4. The known scoring and prose Truth Lock defects are the next major work package (Phase 2).

### Suggested Git commit

After local checks pass:

```powershell
git add .
git diff --cached --stat
git commit -m "fix: harden Fesa application persistence and API reliability"
```

Read PROJECT_TREE.txt and PATCH_MANIFEST.json for the exact resulting source layout, pre-/post-file hashes, and new vs replacement files. Retain your original source and backups until the checks pass.
