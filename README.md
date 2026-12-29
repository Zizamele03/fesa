# Fesa

Fesa is a local-first job application assistant that creates a reusable Career Profile, analyzes job opportunities, and generates tailored resumes and cover letters.

**Core principle:** improve the presentation of genuine candidate information, never invent facts. The matching and factual-validation algorithms are conservative and require real-world review before launch. Always review generated documents before submitting.

## Stack

React, Vite, JavaScript/JSX, React Router, Node.js/Express, IndexedDB, PDF.js, Mammoth, React PDF, and a configurable server-side OpenAI-compatible AI API. Cloudflare deployment is planned for Phase 4.

## Local development

Use a supported Node.js version (the foundation tests were run on Node 24). In the project root:

```powershell
npm ci
```

Copy `.env.example` to `.env` **only if you don't already have a local .env**. Configure your existing AI endpoint, model and key. Never place secrets in VITE_* variables, commit them, or share them in archives.

In two terminals:

```powershell
npm run server
```

```powershell
npm run dev
```

Open http://localhost:5173. The backend listens on 127.0.0.1:4000 by default; Vite proxies /api to that port. If you change the ports, adjust vite.config.js and CORS_ORIGIN consistently. /api/health checks the backend without making AI requests.

## Configuration

| Variable | Purpose |
|---|---|
| HOST, PORT | Backend bind address/port; default local-only 127.0.0.1:4000 |
| CORS_ORIGIN | Exact permitted development/production browser origin |
| AI_API_KEY, AI_API_ENDPOINT, AI_MODEL | Existing provider credentials and model, server-side only |
| AI_FALLBACK_MODEL | Optional alternative model **on the same endpoint and key** |
| API_REQUESTS_PER_MINUTE | Per-client process-local request limit (default 12) |
| API_REQUESTS_PER_DAY | Global process-local daily AI-route request budget (default 120) |
| AI_TIMEOUT_MS, AI_ATTEMPT_TIMEOUT_MS | Total and per-attempt provider deadline (default 45000 and 25000 milliseconds) |
| AI_MAX_CONCURRENT | Maximum simultaneous provider operations (default 3) |

The server applies early request limits, safe JSON errors, capped retries, and provider concurrency limits. These are development safeguards, **not authentication, shared distributed quota counters, independent failover, or production abuse protection**. A real deployment must account for the reverse-proxy topology and the provider's actual limits/data terms.

## Testing

```powershell
npm run lint
npm run test:foundation
npm test
npm run build
```

Optional real IndexedDB regression test using an installed Chromium-family browser and an isolated temporary profile/localhost origin, not your existing Fesa data:

```powershell
$env:CHROMIUM_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
npm run test:storage-browser
```

Set the path to your actual installed Chrome, Chromium, or Edge executable. Do not install another browser just to run this optional test. See the patch guide for manual tests and known verification limits.

## Privacy and data

Fesa parses uploaded files locally, then sends editable extracted resume text to the AI service only when the user initiates extraction. Job analysis and generation also use the configured AI service; generation excludes structured reference contact data and direct personal contact fields, but the user should still review/redact free-text details before transmission. Browser storage is not encrypted by Fesa and is not synced. Dashboard includes a confirmed local-data clear action, which does not delete any data already processed by the provider. Back up profiles and documents before clearing.

## Current status

See `docs/Fesa_Finish_Roadmap.md` for the final four-phase plan. Original development and fine-tuning roadmaps are retained as historical references.

### Intelligence & Truth Lock (Patch 02)

Run `npm run test:intelligence` alongside the foundation suite. New matches use evidence-based coverage of actual extracted requirements, not a hiring probability or ATS score. Related and uncertain suggestions are not confirmed matches. Review extracted profiles before use, compare the job requirements to their source posting, and always read generated documents before submitting. AI chooses source-backed statements; unsupported rewrites are rejected or replaced with safe local wording. User-edited documents need explicit approval before export. Provider failure uses a local draft, visibly labelled. See `docs/Fesa_Finish_Roadmap.md` for remaining verification and launch steps.


### Match consistency (Patch 02.1)

Run `npm run test:match-consistency`. The source posting, rather than the AI's arbitrary requirement grouping, determines scored items when recognized qualification sections exist. An identical current-version job analysis can be reused locally in a new application; matches are always recomputed from the current profile. Confirmed coverage counts directly supported normalized requirements; estimated capability fit adds limited deterministic partial and related credit. Neither metric is an ATS score or probability of employment. Critical gaps and non-scored eligibility/availability conditions require review. Unstructured postings use a more conservative grounded-extraction fallback; inspect the original job posting. Refresh v2 saved matches to use match schema v3 (no IndexedDB migration).

### Semantic intelligence and evidence calibration (Patch 02.2)

Run `npm run test:semantic-calibration` in addition to the previous suites. Match schema v4 separates direct factual coverage from a bounded capability estimate. The optional AI layer proposes source-quoted relationships; a second, separate model assessment reviews them. Both passes can be wrong, and a model's judgement is not factual verification. Only reviewed, validated relationships can increase the estimated fit; they never increase confirmed coverage or authorize generated claims. Scoped requirements retain their duration, production, proficiency and credential gates. Identical completed assessments can be reused locally without additional provider calls; **Refresh AI Assessment** can intentionally request a fresh review. Re-running a match clears application-specific requirement reviews and marks existing documents for review. No new database stores, packages, API keys or paid service required. Match evidence sent to the configured provider is minimized, but free-text evidence may still contain sensitive details. Review your profile before initiating AI analysis.
