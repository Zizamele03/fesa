# Fesa — Codebase Audit and Finish Plan
**Audit date:** 27 December 2026  
**Scope:** supplied fesa.zip (current snapshot); assessment against the enclosed MVP and fine-tuning roadmap.

## Executive assessment

Fesa has a substantial functional foundation. Its React/Vite UI, Node/Express backend, local IndexedDB stores, PDF/DOCX extraction, profile editor, job analyzer, deterministic and optional AI-assisted matcher, requirement review, resume and cover-letter editors, and PDF renderers are implemented. The core architecture is worth retaining.

**Release decision: continue development; not yet ready for public beta or paid use.** The critical gaps are evidence quality, scoring correctness, application identity and persistence, data privacy, and API reliability. Do not rebuild the app or add unrelated features. Source changes were deliberately not made during this audit.

## Scope and verification

- 95 files under src and server; approximately 14,687 lines including tests and CSS.
- 11 Vitest files containing 109 explicit test declarations.
- Directly inspected the source, configuration, lockfile, bundled roadmap and Git index metadata.
- Ran isolated Node.js probes using synthetic candidate and job data; no live provider calls, credentials, or real resume data used.
- All .js and .mjs files in src/server passed Node syntax checks. JSX syntax/rendering is not covered by this check.
- ESLint executed using archived dependencies: **2 errors** (RequirementReviewModal.jsx:57, synchronous state update in effect; claimValidator.js:23, unused import). Current config also does not explicitly apply recommended rules to server .mjs files.
- Full Vitest run and Vite build attempted; both blocked at startup by missing Linux Rolldown binding. The archive contains Windows-specific node_modules. An offline clean dependency install failed due to an unavailable npm cache entry. No passing test/build claim is made.
- No live UI/browser/device, live-AI, actual PDF fidelity, or dependency vulnerability scan was completed. These are required before rollout.

## Findings grounded in the actual code

### 1. Critical — Truth Lock is not a reliable factual verifier

**Files:** src/services/claimExtraction.js (extractKeyTerms, validateTextAgainstSource), resumeTruthLock.js, coverLetterTruthLock.js, claimValidator.js, server/services/resumeGenerator.mjs, server/services/coverLetterGenerator.mjs.

The current prose check looks for numbers, already-known entities, and capitalized words. If it extracts no suspicious terms, unsupported claims may pass. It also treats source keyword presence as factual support without proving the action, subject, negation, duration, or role. Routine sentence-starting words can be misidentified as invented entities, stripping good prose and sometimes the entire summary.

**Reproduced:** a candidate with only customer-support assistant experience was given the statements “I led the entire department and negotiated contracts” and “I am an expert in kubernetes.” Both survived resume validation with zero violations. A fabricated senior-executive summary and corresponding cover-letter claims also survived. The current generated schema does not carry per-claim source IDs.

Existing structured-field copying (employer, position, dates, education, certification, contact details) is a useful safeguard. Preserve it. Move toward stable source IDs and structured facts; let AI select and rewrite only supported material, verify claim-to-source relationships, and fall back to source-backed wording for unsupported or ambiguous paraphrases. Do not equate an AI judgment with verification. Human review and visible provenance remain necessary; no claim of zero hallucinations. User edits should be retained as explicit user-provided assertions, not mislabeled as system-verified. Review and freshness checks should run before export.

### 2. Critical — Match scores and classifications are misleading

**Files:** src/services/matchEngine.js (WEIGHTS, calculateSkills, calculateEducation, calculateExperience, calculateProjects, matchKeywordList, computeMatch), truthLock.js, aliasMap.js.

- Weights sum to 0.95, so even a perfect result is capped at 95%.
- Categories without requirements award 100%; empty profile and empty requirements produce 95%; failure of the only required tool gives 60%.
- Required/preferred qualifications and certifications are extracted but not explicitly evaluated by computeMatch.
- Duration is token overlap rather than date arithmetic. A one-month support role was marked matched for “5 years of customer support.”
- An identical National Diploma in Agriculture is classified missing because degree/field maps are incomplete. Short skill aliases are context-insensitive, normalization is ASCII-centric, and all skill categories are flattened.
- A source reading “No experience with Kubernetes” was treated as an 80% matched requirement.
- Projects are inferred from technical skills, experience and keywords; they can duplicate requirements and penalize people whose evidence is in work history rather than a projects section. Keywords can be counted without evidence and partial matches can inflate their contribution.
- Evidence sometimes echoes the requirement instead of the actual supporting text (findEvidenceForSkill). Education evidence selection can point to an earlier partial record instead of the record satisfying the whole requirement.

**Fix direction:** structured job requirements with original quotations, importance and alternatives; domain-aware evidence and conservative contextual matching; evaluate mandatory licences, certifications, education and dates independently; support no-formal-qualification, student and practical experience pathways; handle unknown/ongoing/overlapping dates; score only applicable evidence with clear weighting and no duplicate requirements. Display required requirement coverage separately from overall alignment. Label the score as a transparent heuristic, not an ATS score or probability of hiring.

### 3. High — Semantic AI assistance is limited and can mislead

**Files:** src/services/aiMatchMerge.js, src/pages/JobAnalysis.jsx, src/services/matchSuggestionApi.js, server/routes/matchAnalysis.mjs.

The AI can suggest only “related” for missing terms, uses a capped list of skill names/technologies, excludes much experience and project narrative, and does not resolve clear novel aliases to supported matches. The merge verifies IDs and explanation length, not whether the proposed relationship is meaningful. A synthetic suggestion linking Excel to forklift operation was accepted, changed missing to partial/30 and removed it from the required-missing list; overall and breakdown scores stayed unchanged. AI failure is returned as aiAvailable:false but the page ignores that flag and may report “no improvement.”

**Fix direction:** relevant evidence retrieval across industries, typed semantic suggestions (equivalent, related, transferable, ambiguous), category and mandatory-requirement constraints, explicit uncertainty, evidence snippets and deterministic fallback. Only promote equivalence when supported and contextually safe; a related capability does not satisfy a different licence, qualification, tool or duration. Recalculate one consistent scoring model.

### 4. High — Requirement review can promote the wrong information

**Files:** src/services/requirementReviewStore.js, src/components/RequirementReviewModal.jsx, src/pages/MatchAnalysis.jsx, src/pages/ApplicationPackage.jsx.

Review includes all missing/partial/unverified categories, and getAttestedSkills turns confirmed requirements into skill strings without category restrictions. Reproduced: a degree and five years of experience became entries in “Additional Skills.” Requirement ID compares only category, importance and wording; it is not tied to profile revision or source evidence. Saved review decisions can remain valid after changes and existing generated docs are not invalidated when a confirmation is revoked. Related-context decisions are retained but not used as independent facts. Application-specific review is a sound concept; preserve it.

**Fix direction:** attestation only for atomic skills. Qualifications, dates, licensing and experience changes require the appropriate structured profile field and explicit confirmation. Invalidate stale review and generated documents; make provenance and undo visible; no auto-selection.

### 5. Critical — Application identity, durability and editing

**Files:** src/pages/Dashboard.jsx, NewApplication.jsx, JobAnalysis.jsx, MatchAnalysis.jsx, ApplicationPackage.jsx; src/services/applicationStore.js, careerProfileStore.js, indexedDb.js.

- Dashboard lists at most five records without an open/delete action and claims 100% completion whenever any profile exists.
- Job/Match pages depend on router history state, not durable application IDs. Back from match links to Job Analysis without state.
- Application Package silently falls back to the newest saved application if a requested ID is invalid or not found; this can produce or export a package for the wrong employer.
- Failed IndexedDB writes are often logged but ignored. NewApplication navigates even when creation fails. ApplicationPackage makes generation/edit state appear successful when certain writes fail. Profile loading returns null for read failure; import can claim success despite failed persistence.
- Concurrent resume and letter work uses captured application state, and applicationStore performs separate read then write transactions. Overlapping writes can lose updates; regeneration/edit/export can operate on stale state.
- Resume edits are marked userEdited but bypass factual validation; cover-letter edits have no comparable marker or regeneration confirmation. Deliberate user edits must not be silently stripped, yet must be explicitly distinguished from supported AI content.
- Store-level deletion functions exist but no deletion UI invokes them. Financially important user work needs reliable save, reopen, backup and recovery.

**Fix direction:** persistent application-specific routes, explicit invalid-ID/empty states, atomic patches, save/error state and in-flight safeguards, generation/profile/review revisions, draft protection, explicit regenerate and delete actions, local backup, and a real application workspace or dashboard list.

### 6. High — Provider reliability, privacy and deployment

**Files:** server/index.mjs, server/routes/*.mjs, server/services/aiProvider.mjs, server/services/careerProfileExtractor.mjs, vite.config.js, .env.example, README.md.

- Server-only API key is correct; 1 MB JSON limit plus some per-route limits are present. Resume generation validates only shallow types; response normalizers can accept structurally incomplete or fabricated data. Prompt instructions alone are not proof.
- No fetch deadline, client cancellation propagation, global/per-client concurrency cap, rate limiting, usage meter or protected beta access. Repeated 429 retries can wait at least 45 seconds on the default delays before the same-endpoint fallback, in addition to request time. Retry-After can extend waits; provider error bodies are logged. A fallback model under the same endpoint/key is not independent-provider failover.
- Uploaded document text, including reference contact information, is sent to the AI during profile extraction; later generation digests exclude references but include candidate personal details. Local-first does not mean nothing leaves the browser. References are stored by default in the generated object even if hidden from render.
- Need clear pre-send disclosure, redaction/minimization, intentional reference inclusion, sensitive-log avoidance, local deletion, and accurate policy. Validate safe links on all ingestion and output paths; preserve optional certification/project URLs correctly.
- Local Express server and Vite dev proxy are implemented; no production Cloudflare Worker/Pages routing/configuration was found in source. README describes Phase 0, does not show backend startup, and .env.example omits the supported AI_FALLBACK_MODEL variable.
- Archive contained .env, .git, node_modules and dist. .env was not extracted, read or used. Current Git index has 262 tracked node_modules paths and no tracked .env or dist. This does not establish that secrets were never committed historically.

**Fix direction:** rotate credentials included in the archive; prevent future secrets in shared archives and Git; untrack generated dependency paths without deleting local source. Add strict boundary schemas, safe logs, bounded timeouts/retry budgets and error codes, provider-independent fallback if configured, quota enforcement and cost metrics without personal content. Use the smallest practical production deployment change after testing runtime compatibility. Private beta can be quota-bounded and low/no-cost where available, but provider free-tier capacity and data terms must be checked before public launch. No promise of unlimited free AI.

### 7. High — Document quality and output fidelity

**Files:** src/components/GeneratedResume.jsx, pdf/ResumeDocument.jsx, pdf/CoverLetterDocument.jsx, ResumeEditor.jsx, src/utils/resumeSectionOrder.js, src/services/pdfExport.js, resumeTruthLock.js.

Resume and cover-letter previews, editable sections, optional references, generation summary fallback, links and PDF renderer exist. Section ordering uses a common helper, but the preview receives the current Career Profile while PDF export does not pass it. Reproduced: preview with profile experience and a resume containing no experience puts skills ahead of education; export selects early-career order and puts education/projects first. PDF tests presently check filename functions, not actual rendered content, links, page breaks or ATS readability. Need a stable shared document view model with consistent section order and source-backed summary fallback for valid profiles. Preserve dates, names, multilingual text, optional links, personal details and reference choices. Export actual latest edits; test native/selectable PDF text, long/multi-page layouts, hyperlinks, mobile usability and no internal metadata. Resume layout should be straightforward for recruiters; no claim of guaranteed ATS compatibility.

### 8. Medium — User experience and premium value

Current pages and visual components supply a useful baseline, but workflow is fragmented and includes technical terminology and repeated match sections. First-time user cannot start a manual empty profile from the current screen; this excludes some job seekers with no existing CV. Job analysis requires separately entering company and title even where posting contains them. Existing settings store is not surfaced.

Once data and accuracy work: one guided application workspace with steps (Profile → Job → Match/review → Documents), offer a manual profile start, optional auto-extraction of editable metadata, clear progress and recovery, evidence-linked change review, professional readable CV, one-click generation of both documents with individual retry/edits. Keep job and document versions locally. Consider DOCX export, selectable templates and cloud sync later; DO NOT introduce payments, accounts, expensive tooling, or a broad tracker to fix current MVP issues.

## Finish plan (replacement for broad Phase G; keep prior phases)

| Work package | Priority | Concrete exit criteria |
|---|---|---|
| G0 — Baseline/repository hygiene | P0 | Secrets rotated; tracked dependencies cleaned; normal cross-platform install; lint includes server and passes; test/build baseline reproduced; fixture tests added for findings. No broad rewrite. |
| G1 — Application integrity | P0 | Every saved application can be opened/edited/deleted by stable ID; no wrong-record fallback; atomic saves and explicit failed-save states; profile data migration and draft/regen guards; reviewed/generated revisions correct. |
| G2 — Truth, matching and extraction | P0 | Structured evidence IDs; per-claim safeguards including unfamiliar lowercase skills and factual actions; profile review and ambiguous categories; applicable normalized scoring, required/preferred/mandatory criteria, dates, aliases and cross-industry benchmarks; safe attestation and AI fallback. |
| G3 — Document UX and fidelity | P0 | Editable, source-backed resume and personalized letter; stable section ordering across preview/export; final review; actual generated PDF text/link/page-break tests; no silent content loss. |
| G4 — Privacy, security and AI reliability | P0 | Pre-send disclosure/data minimization, delete local data, guarded API and request limits, timeout/retry/usage limits, redacted logs, safe import/URLs, documented environment variables and testable backend. Required before real-user tests. |
| G5 — User experience and CSS polish | P1 | Guided workflow, optional manual CV/profile creation, consolidated results, accessible controls, responsive layout, actionable statuses, saved applications, useful error recovery; no over-engineering. |
| G6 — Deployment and controlled beta | P0 gate | Repeatable clean build and verified API deployment/HTTPS; workflow and export tests on actual browsers/devices; 5–10 invited users across sectors and career stages; quota-aware access; acceptance and feedback. Fix severe beta failures before release. |

Privacy/security and repository hygiene must start early; the work packages are not a reason to postpone critical protections. Proceed in small patches with regressions and the user's original working flows preserved.

## Minimum release gates

1. No known critical factual or wrong-application/storage bugs.
2. Correct, explainable required/optional match coverage on a synthetic fixture suite (IT, hospitality/retail, healthcare, logistics/trades, finance, education, graduate/no degree, career changer, experienced professional, multilingual CV).
3. Complete real-device end-to-end test including save/reopen, edit, regeneration, review/undo, export and deletion, with actual text and hyperlink verification of PDFs.
4. Bounded API use, transparent quota handling and privacy disclosure before real personal data is sent to a provider.
5. Invited beta users can complete the process without help, understand what Fesa inferred versus what they supplied, and would submit the documents.
6. Measure successful generation/export rates, time-to-first-package, user corrections, API calls/tokens per complete package and willingness to pay. Collect content-free metrics/explicit feedback, not users' resumes in diagnostic logs.

## Commercial direction

Fesa's strongest potential differentiation: **a reusable career profile and transparent, evidence-grounded tailoring in one fast application workflow**. Users should be able to see why wording changed, what is missing, and what they personally confirmed. Avoid presenting the score as a hiring probability; do not promise perfect AI or guaranteed jobs.

A later paid tier can deliver more application packages, richer document formats/templates, history or secure synchronization when demand and costs justify them. Preserve a useful free entry point. Determine real inference cost and user demand in beta before pricing or monetization. The original cost-free development constraint remains; public unlimited AI service cannot be assumed to be free.

## Immediate next action

Implement G0 as a small baseline patch, then G1/G2 without adding unrelated features. Provide actual changed files and regression evidence, not summaries that claim unexecuted tests. Retain the original upload unchanged, and use versioned patches with clear commands to apply and test locally in VS Code.
