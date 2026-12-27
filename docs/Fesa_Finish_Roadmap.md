# Fesa — Final MVP Finishing Roadmap

Updated: 27 December 2026

Fesa retains its existing React/Vite + Node/Express architecture and source tree. Development is free-first, local-first, truthful, accessible and cross-industry. This roadmap supersedes the broad Phase G work packages without deleting the historical roadmap.

## Phase 1 — Foundation, Reliability & Security

- Repository hygiene and secret exclusion; rotate previously shared keys.
- Preserve IndexedDB data; durable routes, atomic updates, stale-write checks, honest save/error handling, saved-application recovery/deletion.
- Profile/review revision checks and deliberate handling of stale documents; prevent accidental replacement.
- Bounded AI request sizes, timeouts, retries, concurrency, and quota guards; privacy disclosure and minimized generation payloads.
- Baseline tests, lint including backend, local server startup and build.
- Exit: local smoke test and all runnable regression checks pass; existing workflows and profile data remain intact.

**Patch 01:** foundation code delivered. Local full-build, full Vitest, and real-browser storage/UX sign-off still required. Production authentication/abuse controls and provider terms remain deployment work.

## Phase 2 — Intelligence & Truth Lock

- Improve Career Profile and job extraction across industries/languages; structured requirement types, required/preferred, alternatives, experience duration and qualifications/licences.
- Compute scores only on applicable evidence; avoid inflated scores, duplicates and misleading ATS/hiring-probability claims.
- Use AI for interpretable semantic suggestions grounded in actual evidence, including aliases and transferable skills. Keep deterministic fallback, distinguish equivalent vs related vs missing, and handle ambiguity.
- Strengthen source IDs, claim-level Truth Lock, negation/role/context verification, faithful paraphrases and safe fallback. Distinguish user-approved facts from independent verification.
- Make requirement attestations atomic, reversible, and linked to the correct profile/application revision; qualifications, licences and durations need structured candidate facts.
- Exit: positive and adversarial test fixtures across industries and career stages demonstrate evidence-grounded results and truthful generation.

## Phase 3 — Document Quality, UX & Branding

- ATS-readable professional resume and cover letter, source-backed professional summary, editable sections, preview/PDF consistency, real PDF pagination/text/link tests, optional references with privacy choices.
- Balancing a simple guided job-to-package experience with powerful matching explanations and user controls. Clear error, success, loading and empty states; responsive mobile layouts and keyboard accessibility.
- Original Fesa brand identity, logo and favicon. Integrate with existing design system; no unrelated redesign.
- Exit: users can edit, review, save and export polished documents quickly. No hidden metadata or unintended omissions.

## Phase 4 — Deployment & Beta Launch

- Verify clean production build, frontend and API compatibility, HTTPS/domain, secret management, protected/quota-bounded beta access, safe logs and privacy disclosures. Current in-memory request limits are insufficient for a public distributed service.
- Test realistic journeys with synthetic and consented real-world examples, desktop/mobile and pressure/failure cases. Conduct private beta with 5–10 varied job seekers and refine critical issues before public launch.
- Measure useful content-free metrics (completion, export, correction counts, generation time, provider cost); capture voluntary feedback without collecting résumés in diagnostics.
- Exit: no known critical data-loss, wrong-job or factual-accuracy defects; reliable submission-ready workflow and sustainable deployment.

## After MVP

Delay monetization until adoption, user trust and actual costs justify it. Do not promise unlimited free AI or guaranteed hiring outcomes. Paid value can later come from more application packages, richer export options/templates, application management and optional cloud sync — only if genuine demand is demonstrated.
