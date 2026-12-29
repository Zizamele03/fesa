# Fesa Phase 2.2 — Semantic Intelligence & Evidence Calibration
Patch v0.2.2 | 28 December 2026

## Install over Phase 2.1 (v0.2.1)
1. Stop both development servers. Commit or back up your current source files and export your Career Profile and any important documents.
2. Extract the ZIP to a temporary location. Copy **the contents** of the included `fesa/` folder into your existing project root (the folder containing package.json). Replace the listed files and add the new ones. Do not create fesa/fesa.
3. PATCH_MANIFEST.json is an inventory/checksum record, not executable code. PATCH_GUIDE.md, PROJECT_TREE.txt and TEST_RESULTS.txt are reference documents; you can keep them outside the project. No deletions or dependency changes. Do not replace your .env, node_modules or package-lock.json.
4. Run from the project root in PowerShell:

```powershell
npm run lint
npm run test:foundation
npm run test:intelligence
npm run test:match-consistency
npm run test:semantic-calibration
npm test
npm run build
```

5. Restart `npm run server` and `npm run dev` in separate terminals. Keep the same browser/origin to access existing IndexedDB data.
6. Open a saved job, return to Job Analysis and run Analyze My Match. Version 3 saved matches must be recalculated. Existing generated documents are kept but marked for review; previous application-specific requirement reviews must be redone. No DB migration is needed.
7. If something fails, restore the prior committed files. Do not clear browser storage to troubleshoot.

## What changed
- Direct factual coverage: existing deterministic source-led requirements, explicit language evidence and confirmed alternatives only. AI may never change this score.
- Deterministic estimate: actual supported portions of scoped requirements earn limited credit. Named skills cannot prove experience duration, production ownership, real users, or a full qualification. Single partial component generally 35; multiple distinct supported activity components of a noncritical requirement 50; known related/transferable matches remain limited. Explicit human language evidence with insufficient level/mode can contribute partial fit, not confirmation.
- Semantic estimate: a first model proposes up to 18 source-paired relationships and a second model reviews eligible proposals. Exact full evidence quote, job excerpt, compatible category, positive source, and bounded relationship are required for credit; unreviewed advice cannot change a score. The strongest bounded contribution per requirement wins; no stacking with deterministic credit.
- Semantic weights (per requirement, not points added to entire result):
  | evidence | related | transferable | equivalent terminology |
  |---|---:|---:|---:|
  | named capability | 15 | 25 | 30 |
  | documented activity | 20 | 35 | 45 |
  Scoped, critical, alternatives and experience capped at 35 semantic credit. Direct confirmed = 100. Required/preferred aggregation unchanged. Weights are a product heuristic, not an ATS rank, probability, or validated hiring predictor.
- Two model assessments are not independent verification of a candidate's facts. Known false-equivalent cases, protected conditions, credentials, and language levels cannot get semantic credit. Other errors remain possible; review source evidence.
- Deduplicated evidence display retains source pointers. One filterable requirements list replaces repeated full cards. Review critical gaps and manual employment conditions separately.
- Completed semantic assessment stored with the existing application record, keyed by match version, policy version, exact normalized posting identity, profile revision and sent evidence/requirements. Reuse locally across identical applications. Profile or posting edits invalidate it. Deliberate Refresh AI Assessment bypasses reuse; if refresh fails, a compatible prior completed assessment is retained. First-pass failure, incomplete review and malformed output are not considered completed. No global cache or new DB.
- Fresh semantic assistance may require two logical provider operations (with existing capped retries/fallback and timeouts). It may use more quota than 2.1; no new provider or dependency. Deterministic matching remains available if review fails. Request caps remain local development safeguards. Identical input reuse normally avoids repeating semantic calls; intentional refresh, changed evidence/location/profile, a deleted saved assessment or new browser may change estimates.
- Only relevant profile evidence is sent, excluding structured references, direct personal fields, human language/credential matching and obvious contact-like free text where possible. Free text can still contain sensitive information. No absolute privacy guarantee.
- Truth Lock v2 remains authoritative. AI-estimated partial relationships are not resume facts. Existing skill attestation and generation safeguards still apply.

## Regression fixture (not your actual CV)
Synthetic, anonymized Blacksmith-style profile/posting:
- Normalized required items: 7.
- Direct confirmation: REST APIs only (14%).
- Deterministic estimated capability fit: 24%.
- Mock reviewed transfer from functional/integration testing to evals and named Docker related to cloud deployment: 31% total estimated fit.
- Two critical experience/production gates remain unconfirmed. Webhooks stays missing.
These numbers are fixture assertions, not an observed live-model result or a target score. Your profile can produce a different estimate or no increase at all.

## Manual sign-off
1. Use your same saved profile and Blacksmith job; capture confirmed count, deterministic estimate, estimated fit, critical gaps and AI status. Confirm normalized list remains seven unless source changed.
2. Repeat with the exact same company/title/posting and unchanged profile. Completed reviewed assessment should be reused and scores stay the same; a failed review may be retried.
3. Check production/real users, duration and tool-specific scope remain unconfirmed unless directly supported. Verify English only gets confirmed when required mode/level is recorded; do not add qualifications solely for a score.
4. Check each semantic relationship's actual source and caveat; Docker does not prove cloud deployment, generic testing does not prove LLM evaluation.
5. Deliberately refresh the AI assessment; reproduce a provider outage or stop backend after job analysis. Deterministic score remains usable; prior completed exact input can be retained. Retry after restarting.
6. Try profiles for retail, healthcare, trade, education, finance and graduate roles, including no qualifications and informal work. Test Java vs JavaScript, related vs equivalent tools, credential/scope gates, ambiguous/negative text, duplicate sources and prompt injection.
7. Review/edit the Career Profile; verify fresh semantic review is attempted after changes. Test no data loss across reload and old app routes.
8. Generate, edit and export both documents. No AI suggestion or missing qualification should become a candidate fact. Check exact approved content and no evidence metadata in PDFs.
9. Test mobile and keyboard navigation, filtering and review modal; ensure long text is usable.

See TEST_RESULTS.txt for actual local checks and unverified items. Commit after your local validation:
```powershell
git add .
git commit -m "feat(match): calibrate semantic evidence and capability fit while preserving Truth Lock"
```

## Patch file roles
- `src/services/requirementFacets.js`: literal components, partial evidence and human language scope.
- `src/services/semanticPolicy.js`: shared quote/scope/privacy checks, relationship limits.
- `src/services/semanticAssessmentCache.js`: versioned local reuse.
- `src/services/matchEngine.js`, `jobRequirements.js`, `postingRequirements.js`: deterministic evidence, normalization, scoring and conditions.
- `src/services/aiMatchMerge.js`, `matchSuggestionApi.js`: bounded request and safe merge.
- `server/routes/matchAnalysis.mjs`, `server/services/matchSuggestionExtractor.mjs`, `server/utils/matchSuggestionValidator.mjs`, `server/services/aiProvider.mjs`: proposal/review, validation, provider deadline.
- `src/pages/JobAnalysis.jsx`, `MatchAnalysis.jsx`: review/reuse/refresh and clarity.
- `tests/`: existing regressions updated for versioned behavior; new semantic regression suite.
- `package.json`, `README.md`, `docs/Fesa_Finish_Roadmap.md`: script and documentation.
