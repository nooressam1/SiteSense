# SiteSense

SiteSense is an automated website auditing backend (`sitesense-api`) built with NestJS, Playwright, Lighthouse, axe-core, BullMQ, Prisma, PostgreSQL, and Groq. It crawls publicly accessible websites, checks **SEO**, **accessibility**, **performance**, and **design/usability ("AI slop" & unfinished-template) heuristics**, computes deterministic 0–100 health scores, generates plain-English AI explanations and fixes, and can deliver downloadable HTML reports via email.

---

## Key Features

- **Same-Origin Playwright Crawler**
  - Crawls up to `30` same-origin HTML pages per audit (`MAX_PAGES = 30`), capped at `3` pages per URL template pattern (`MAX_PAGES_PER_TEMPLATE = 3`).
  - Tracks link depth, internal inlinks, redirects, HTTP errors, and non-HTML assets.
  - Detects access gates before auditing (HTTP `401`/`403`/`429`/`999`, sign-in redirects, in-page login forms, and Cloudflare/CAPTCHA bot challenges). If no public page can be audited, the audit fails cleanly with a descriptive error.

- **Multi-Domain Auditors**
  - **SEO (Per-Page & Site-Wide)**
    - Per-page rules: `missing-title`, `missing-meta-description`, `missing-canonical`, `multiple-canonicals`, `invalid-canonical`, `missing-h1`, `multiple-h1`, `heading-hierarchy`, `missing-image-alt`, `empty-image-alt`, `missing-html-lang`, `robots-meta-issue`, and `http-status-error`.
    - Site-wide rules: `broken-internal-link`, `duplicate-title`, `duplicate-meta-description`, plus `robots.txt` (`missing-robots-txt`, `invalid-robots-txt`) and XML `sitemap.xml` validation (`missing-sitemap`, `invalid-sitemap`).
  - **Accessibility**
    - Runs automated WCAG/accessibility checks on every crawled page via `@axe-core/playwright`.
  - **Design & Usability Heuristics (`ai-slop`)**
    - Flags common AI-generated boilerplate and unfinished-template issues: `ai-cliche-copy`, `placeholder-content` (`Lorem ipsum`, `Acme Corp`, `TODO`/`TBD`, fake 555 numbers, bracket placeholders, etc.), `dead-cta-links` (`#` or `javascript:`), `dead-buttons`, `dead-form-action`, `excessive-emoji-headings`, `missing-favicon`, `missing-og-image`, `overly-verbose-copy`, `ai-gradient-slop` (purple-to-blue gradients), `glassmorphism-overuse`, and `heavy-glow-shadows`.
  - **Performance (Google Lighthouse)**
    - `SelectorService` collapses sibling URLs (3+ children under the same parent) into slug templates (e.g., `/blog/:slug`) and picks up to `5` representative pages (`LIGHTHOUSE_BUDGET = 5`): always the start page, plus top-scored template groups weighted by group size, shallow depth, and key paths (`/cart`, `/checkout`, `/contact`, `/pricing`).
    - Records Performance score, LCP, FCP, TBT, CLS, Speed Index, and run duration.

- **Deterministic Scoring & Prioritization**
  - Findings are grouped by `(source, ruleId)` into `FindingGroup` records and assigned a `priorityScore` (`1–100`):
    - Severity base (`critical`: 70, `serious`: 55, `moderate`: 35, `minor`: 15) + rule impact boost + site-wide reach boost (up to +15) + log-scaled occurrence volume boost (up to +10).
  - Computes `0–100` category health scores (`accessibilityScore`, `seoScore`, `designScore`) and a weighted `overallScore`:
    - **30%** accessibility (`axe`)
    - **30%** SEO (`seo`)
    - **25%** Lighthouse performance
    - **15%** design/usability (`custom`)
    - Weights automatically re-normalize when no Lighthouse runs succeed.

- **AI Remediation Explanations (Groq)**
  - Batches grouped findings (default batch size `6`) through Groq's chat completions API (`openai/gpt-oss-20b` by default, with automatic HTTP `429` retry/backoff) to populate `explanation`, `suggestedFix`, and `userImpact` on every `FindingGroup`.

- **Email Report Delivery (Resend)**
  - Sends a formatted summary email with a standalone downloadable HTML report attachment (`sitesense-audit-<host>.html`) containing full findings, metrics, and AI guidance.

- **Security & Resource Protection**
  - **SSRF Protection**: Validates URL syntax (`http://`/`https://` only, no embedded credentials or control chars, max length `2048`), resolves DNS records to block localhost/private/reserved IPs, intercepts Playwright network requests to abort unsafe targets, and caps site-file redirects (`5`) and size (`5 MB`).
  - **Rate Limiting & Quotas**: Per-IP daily audit quota (default `3` audits/day, resets at midnight UTC, Redis-backed with in-memory fallback) and a rate limiter on `POST /scans/:id/email` (default `5` requests per `15` minutes).
  - **Hardening & Retention**: Disables `x-powered-by`, sets strict security headers (`nosniff`, `DENY`, `no-referrer`, `CSP`, `Permissions-Policy`, and `HSTS` in production), configures CORS from env, and runs a daily midnight cron job to delete audits past their 24-hour TTL.

---

## Architecture & Audit Pipeline

Audits run asynchronously through a BullMQ queue pipeline backed by Redis and persisted in PostgreSQL via Prisma:

```text
POST /scans
    │
    ▼  (creates Audit with status: "queued", enqueues job)
[crawl queue]  CrawlProcessor (concurrency: 2)
    ├─ Marks status: "crawling"
    ├─ Playwright crawl (<= 30 pages, <= 3 per template) + axe + SEO + ai-slop
    ├─ Persists AuditPage, FindingGroup (with priorityScore), AuditFinding
    ├─ Marks status: "analyzing"
    └─ Creates BullMQ Flow ("scan-flow")
            │
            ├─► [lighthouse queue]  LighthouseProcessor (concurrency: 1)
            │       └─ Audits up to 5 representative pages (failures ignored by parent)
            │
            ▼  (after child jobs finish)
[report queue]  ReportProcessor (concurrency: 1)
    ├─ Marks status: "explaining"
    ├─ Groq batches populate explanation, suggestedFix, userImpact
    ├─ Computes category & overall health scores
    └─ Marks status: "completed"
```

**Audit Status Lifecycle:** `queued` → `crawling` → `analyzing` → `explaining` → `completed` (or `failed` on unrecoverable errors / blocked access gates).

---

## Tech Stack

- **Framework & Runtime:** NestJS 12, TypeScript 6 (ESM), Node.js 24
- **Crawling & Auditing:** Playwright (Chromium), `@axe-core/playwright`, Lighthouse 13
- **Queues & Caching:** BullMQ 6, Redis (`ioredis`), `@nestjs/schedule`
- **Database & ORM:** PostgreSQL (Neon), Prisma 6
- **AI & Email:** Groq API (chat completions JSON mode), Resend API
- **Tooling & Testing:** Vitest, Oxlint, Prettier, Docker

---

## Project Structure

```text
SiteSense/
├── README.md
└── sitesense-api/
    ├── Dockerfile                    # Production container (Node 24 + Chromium)
    ├── .env.example                  # Environment variable template
    ├── prisma/
    │   ├── schema.prisma             # Account, Audit, AuditPage, LighthouseRun, FindingGroup, AuditFinding
    │   └── migrations/
    ├── scripts/
    │   └── ensure-services.mjs       # Auto-starts local Docker Postgres/Redis on start:dev
    ├── src/
    │   ├── main.ts                   # Bootstrap, security headers, CORS, trust proxy
    │   ├── app.module.ts             # Root NestJS module & BullMQ configuration
    │   ├── app.controller.ts         # GET / and GET /health
    │   ├── auditors/
    │   │   ├── audit-runner.service.ts
    │   │   ├── seo/                  # Per-page rules, site rules, robots.txt & sitemap checks
    │   │   └── ai-slop/              # Copy, placeholder, dead-link & visual heuristics
    │   ├── crawler/                  # Playwright crawler, access-gate, axe, Lighthouse, page selector
    │   ├── email/                    # Resend client & HTML email/report templates
    │   ├── explainer/                # Groq client, prompt builder & batched explainer service
    │   ├── prisma/                   # PrismaService
    │   ├── queues/                   # Crawl, Lighthouse, Report processors & Redis config
    │   ├── scans/
    │   │   ├── scans.controller.ts   # REST API endpoints under /scans
    │   │   ├── scoring/              # Finding grouper, priority & health scorers
    │   │   └── services/             # Lifecycle, persister, query, finalizer, Lighthouse results
    │   └── security/                 # SSRF URL safety, IP ranges, daily quota & rate-limit guard
    └── test/                         # E2E tests
```

---

## API Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Basic API greeting. |
| `GET` | `/health` | Health check (`{ "status": "ok" }`). |
| `GET` | `/health/ready` | Readiness check that wakes and verifies the PostgreSQL connection (with transient retry). Returns `200 { "status": "ready", "database": "up" }`, or `503` while the database is still waking up. |
| `POST` | `/scans` | Starts a new audit. Body: `{ "startUrl": "https://example.com" }`. Returns `{ auditId, jobId, startUrl, status }`. Enforces SSRF checks and the daily per-IP quota (returns `429` with `Retry-After` and `X-RateLimit-*` headers when exceeded). |
| `GET` | `/scans/quota` | Returns the caller's remaining daily audit quota (`allowed`, `limit`, `remaining`, `resetAtMs`, `retryAfterSeconds`). |
| `GET` | `/scans` | Lists the 20 most recent audits ordered by `createdAt` descending. |
| `GET` | `/scans/:id` | Returns a single audit (UUID) including `pages` (with `lighthouseRuns`) and `findingGroups` (ordered by `priorityScore` desc, `occurrenceCount` desc, including child `findings`). |
| `POST` | `/scans/:id/email` | Emails the summary + full HTML report attachment for a completed audit. Body: `{ "email": "user@example.com" }`. Rate-limited (default `5` requests / `15` min per IP). Returns `{ "sent": true }`. |

---

## Getting Started (Local Development)

### Prerequisites

- **Node.js 24+** and `npm`
- **PostgreSQL** (Neon or a local Docker container named `sitesense-postgres`)
- **Redis** (Redis Cloud or a local Docker container named `sitesense-redis`)
- **Groq API Key** (required — audits fail during the `explaining` stage without `GROQ_API_KEY`)
- **Resend API Key** (optional — only needed for `POST /scans/:id/email`)

### Setup

```bash
cd sitesense-api
npm install
npx playwright install chromium
cp .env.example .env
# Edit .env with your database, Redis, Groq, and (optional) Resend credentials
npx prisma generate
npx prisma migrate deploy   # or `npx prisma migrate dev` when modifying schema locally
npm run start:dev
```

> **Note:** `npm run start:dev` triggers `prestart:dev` (`scripts/ensure-services.mjs`). If `DATABASE_URL` or `REDIS_URL` points to localhost, it automatically starts Docker Desktop (on Windows) and the `sitesense-postgres` / `sitesense-redis` containers. When remote URLs are configured in `.env`, Docker is skipped automatically.

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `DATABASE_URL` | Yes | — | Pooled PostgreSQL connection string used by Prisma at runtime. |
| `DATABASE_URL_UNPOOLED` | Yes | — | Direct PostgreSQL connection string used by Prisma migrations. |
| `REDIS_URL` | Yes* | — | Redis connection URI (`redis://` or `rediss://`) for BullMQ and daily quota. |
| `REDIS_HOST` | No | `127.0.0.1` | Fallback Redis host when `REDIS_URL` is not set. |
| `REDIS_PORT` | No | `6379` | Fallback Redis port when `REDIS_URL` is not set. |
| `GROQ_API_KEY` | Yes | — | API key for Groq AI explanations. |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Groq model identifier used for explanations. |
| `GROQ_API_URL` | No | `https://api.groq.com/openai/v1/chat/completions` | Override Groq chat completions endpoint. |
| `EXPLAINER_BATCH_SIZE` | No | `6` | Number of `FindingGroup` items sent per Groq request. |
| `RESEND_API_KEY` | Email only | — | API key for Resend email delivery. |
| `RESEND_FROM` | No | `SiteSense <onboarding@resend.dev>` | Sender address for report emails. |
| `FRONTEND_URL` | No | `http://localhost:3000` | Frontend base URL (used for CORS fallback and links in summary emails). |
| `CORS_ORIGIN` | No | `FRONTEND_URL` / `http://localhost:3000` | Comma-separated list of allowed CORS origins. |
| `PORT` | No | `3000` | HTTP server port (Docker exposes `10000`). |
| `NODE_ENV` | No | `development` | Enables `Strict-Transport-Security` header when set to `production`. |
| `TRUST_PROXY` | No | `false` | Set to `true` behind a reverse proxy so `req.ip` reflects the real client IP. |
| `SCAN_RATE_LIMIT_MAX` | No | `3` | Maximum audits per IP per UTC day. |
| `EMAIL_RATE_LIMIT_MAX` | No | `5` | Maximum email report requests per IP per window. |
| `EMAIL_RATE_LIMIT_WINDOW_MS` | No | `900000` | Rate-limit window for `POST /scans/:id/email` in milliseconds (15 min). |

\* Either `REDIS_URL` or `REDIS_HOST`/`REDIS_PORT` must point to a reachable Redis instance.

---

## Testing, Linting & Building

Run these commands inside `sitesense-api/`:

```bash
npm test            # Run unit tests (Vitest)
npm run test:watch  # Watch mode
npm run test:cov    # Unit tests with coverage
npm run test:e2e    # Run end-to-end tests
npm run lint        # Type-aware lint (Oxlint)
npm run format      # Format source & tests (Prettier)
npm run build       # Compile TypeScript to dist/
```

---

## Docker Deployment

The production image in [`sitesense-api/Dockerfile`](sitesense-api/Dockerfile) uses `node:24-bookworm-slim`, installs OpenSSL, CA certificates, and Playwright's Chromium binary, exposes port `10000`, and runs database migrations automatically on startup (`npx prisma migrate deploy && node dist/main.js`).

```bash
docker build -t sitesense-api ./sitesense-api
docker run -p 10000:10000 --env-file ./sitesense-api/.env -e PORT=10000 sitesense-api
```

SiteSense is an automated website auditing backend (`sitesense-api`) built with NestJS, Playwright, Lighthouse, axe-core, BullMQ, Prisma, PostgreSQL, and Groq. It crawls publicly accessible websites, checks **SEO**, **accessibility**, **performance**, and **design/usability ("AI slop" & unfinished-template) heuristics**, computes deterministic 0–100 health scores, generates plain-English AI explanations and fixes, and can deliver downloadable HTML reports via email.

---

## Key Features

- **Same-Origin Playwright Crawler**
  - Crawls up to `30` same-origin HTML pages per audit (`MAX_PAGES = 30`), capped at `3` pages per URL template pattern (`MAX_PAGES_PER_TEMPLATE = 3`).
  - Tracks link depth, internal inlinks, redirects, HTTP errors, and non-HTML assets.
  - Detects access gates before auditing (HTTP `401`/`403`/`429`/`999`, sign-in redirects, in-page login forms, and Cloudflare/CAPTCHA bot challenges). If no public page can be audited, the audit fails cleanly with a descriptive error.

- **Multi-Domain Auditors**
  - **SEO (Per-Page & Site-Wide)**
    - Per-page rules: `missing-title`, `missing-meta-description`, `missing-canonical`, `multiple-canonicals`, `invalid-canonical`, `missing-h1`, `multiple-h1`, `heading-hierarchy`, `missing-image-alt`, `empty-image-alt`, `missing-html-lang`, `robots-meta-issue`, and `http-status-error`.
    - Site-wide rules: `broken-internal-link`, `duplicate-title`, `duplicate-meta-description`, plus `robots.txt` (`missing-robots-txt`, `invalid-robots-txt`) and XML `sitemap.xml` validation (`missing-sitemap`, `invalid-sitemap`).
  - **Accessibility**
    - Runs automated WCAG/accessibility checks on every crawled page via `@axe-core/playwright`.
  - **Design & Usability Heuristics (`ai-slop`)**
    - Flags common AI-generated boilerplate and unfinished-template issues: `ai-cliche-copy`, `placeholder-content` (`Lorem ipsum`, `Acme Corp`, `TODO`/`TBD`, fake 555 numbers, bracket placeholders, etc.), `dead-cta-links` (`#` or `javascript:`), `dead-buttons`, `dead-form-action`, `excessive-emoji-headings`, `missing-favicon`, `missing-og-image`, `overly-verbose-copy`, `ai-gradient-slop` (purple-to-blue gradients), `glassmorphism-overuse`, and `heavy-glow-shadows`.
  - **Performance (Google Lighthouse)**
    - `SelectorService` collapses sibling URLs (3+ children under the same parent) into slug templates (e.g., `/blog/:slug`) and picks up to `5` representative pages (`LIGHTHOUSE_BUDGET = 5`): always the start page, plus top-scored template groups weighted by group size, shallow depth, and key paths (`/cart`, `/checkout`, `/contact`, `/pricing`).
    - Records Performance score, LCP, FCP, TBT, CLS, Speed Index, and run duration.

- **Deterministic Scoring & Prioritization**
  - Findings are grouped by `(source, ruleId)` into `FindingGroup` records and assigned a `priorityScore` (`1–100`):
    - Severity base (`critical`: 70, `serious`: 55, `moderate`: 35, `minor`: 15) + rule impact boost + site-wide reach boost (up to +15) + log-scaled occurrence volume boost (up to +10).
  - Computes `0–100` category health scores (`accessibilityScore`, `seoScore`, `designScore`) and a weighted `overallScore`:
    - **30%** accessibility (`axe`)
    - **30%** SEO (`seo`)
    - **25%** Lighthouse performance
    - **15%** design/usability (`custom`)
    - Weights automatically re-normalize when no Lighthouse runs succeed.

- **AI Remediation Explanations (Groq)**
  - Batches grouped findings (default batch size `6`) through Groq's chat completions API (`openai/gpt-oss-20b` by default, with automatic HTTP `429` retry/backoff) to populate `explanation`, `suggestedFix`, and `userImpact` on every `FindingGroup`.

- **Email Report Delivery (Resend)**
  - Sends a formatted summary email with a standalone downloadable HTML report attachment (`sitesense-audit-<host>.html`) containing full findings, metrics, and AI guidance.

- **Security & Resource Protection**
  - **SSRF Protection**: Validates URL syntax (`http://`/`https://` only, no embedded credentials or control chars, max length `2048`), resolves DNS records to block localhost/private/reserved IPs, intercepts Playwright network requests to abort unsafe targets, and caps site-file redirects (`5`) and size (`5 MB`).
  - **Rate Limiting & Quotas**: Per-IP daily audit quota (default `3` audits/day, resets at midnight UTC, Redis-backed with in-memory fallback) and a rate limiter on `POST /scans/:id/email` (default `5` requests per `15` minutes).
  - **Hardening & Retention**: Disables `x-powered-by`, sets strict security headers (`nosniff`, `DENY`, `no-referrer`, `CSP`, `Permissions-Policy`, and `HSTS` in production), configures CORS from env, and runs a daily midnight cron job to delete audits past their 24-hour TTL.

---

## Architecture & Audit Pipeline

Audits run asynchronously through a BullMQ queue pipeline backed by Redis and persisted in PostgreSQL via Prisma:

```text
POST /scans
    │
    ▼  (creates Audit with status: "queued", enqueues job)
[crawl queue]  CrawlProcessor (concurrency: 2)
    ├─ Marks status: "crawling"
    ├─ Playwright crawl (<= 30 pages, <= 3 per template) + axe + SEO + ai-slop
    ├─ Persists AuditPage, FindingGroup (with priorityScore), AuditFinding
    ├─ Marks status: "analyzing"
    └─ Creates BullMQ Flow ("scan-flow")
            │
            ├─► [lighthouse queue]  LighthouseProcessor (concurrency: 1)
            │       └─ Audits up to 5 representative pages (failures ignored by parent)
            │
            ▼  (after child jobs finish)
[report queue]  ReportProcessor (concurrency: 1)
    ├─ Marks status: "explaining"
    ├─ Groq batches populate explanation, suggestedFix, userImpact
    ├─ Computes category & overall health scores
    └─ Marks status: "completed"
```

**Audit Status Lifecycle:** `queued` → `crawling` → `analyzing` → `explaining` → `completed` (or `failed` on unrecoverable errors / blocked access gates).

---

## Tech Stack

- **Framework & Runtime:** NestJS 12, TypeScript 6 (ESM), Node.js 24
- **Crawling & Auditing:** Playwright (Chromium), `@axe-core/playwright`, Lighthouse 13
- **Queues & Caching:** BullMQ 6, Redis (`ioredis`), `@nestjs/schedule`
- **Database & ORM:** PostgreSQL (Neon), Prisma 6
- **AI & Email:** Groq API (chat completions JSON mode), Resend API
- **Tooling & Testing:** Vitest, Oxlint, Prettier, Docker

---

## Project Structure

```text
SiteSense/
├── README.md
└── sitesense-api/
    ├── Dockerfile                    # Production container (Node 24 + Chromium)
    ├── .env.example                  # Environment variable template
    ├── prisma/
    │   ├── schema.prisma             # Account, Audit, AuditPage, LighthouseRun, FindingGroup, AuditFinding
    │   └── migrations/
    ├── scripts/
    │   └── ensure-services.mjs       # Auto-starts local Docker Postgres/Redis on start:dev
    ├── src/
    │   ├── main.ts                   # Bootstrap, security headers, CORS, trust proxy
    │   ├── app.module.ts             # Root NestJS module & BullMQ configuration
    │   ├── app.controller.ts         # GET / and GET /health
    │   ├── auditors/
    │   │   ├── audit-runner.service.ts
    │   │   ├── seo/                  # Per-page rules, site rules, robots.txt & sitemap checks
    │   │   └── ai-slop/              # Copy, placeholder, dead-link & visual heuristics
    │   ├── crawler/                  # Playwright crawler, access-gate, axe, Lighthouse, page selector
    │   ├── email/                    # Resend client & HTML email/report templates
    │   ├── explainer/                # Groq client, prompt builder & batched explainer service
    │   ├── prisma/                   # PrismaService
    │   ├── queues/                   # Crawl, Lighthouse, Report processors & Redis config
    │   ├── scans/
    │   │   ├── scans.controller.ts   # REST API endpoints under /scans
    │   │   ├── scoring/              # Finding grouper, priority & health scorers
    │   │   └── services/             # Lifecycle, persister, query, finalizer, Lighthouse results
    │   └── security/                 # SSRF URL safety, IP ranges, daily quota & rate-limit guard
    └── test/                         # E2E tests
```

---

## API Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Basic API greeting. |
| `GET` | `/health` | Health check (`{ "status": "ok" }`). |
| `GET` | `/health/ready` | Readiness check that wakes and verifies the PostgreSQL connection (with transient retry). Returns `200 { "status": "ready", "database": "up" }`, or `503` while the database is still waking up. |
| `POST` | `/scans` | Starts a new audit. Body: `{ "startUrl": "https://example.com" }`. Returns `{ auditId, jobId, startUrl, status }`. Enforces SSRF checks and the daily per-IP quota (returns `429` with `Retry-After` and `X-RateLimit-*` headers when exceeded). |
| `GET` | `/scans/quota` | Returns the caller's remaining daily audit quota (`allowed`, `limit`, `remaining`, `resetAtMs`, `retryAfterSeconds`). |
| `GET` | `/scans` | Lists the 20 most recent audits ordered by `createdAt` descending. |
| `GET` | `/scans/:id` | Returns a single audit (UUID) including `pages` (with `lighthouseRuns`) and `findingGroups` (ordered by `priorityScore` desc, `occurrenceCount` desc, including child `findings`). |
| `POST` | `/scans/:id/email` | Emails the summary + full HTML report attachment for a completed audit. Body: `{ "email": "user@example.com" }`. Rate-limited (default `5` requests / `15` min per IP). Returns `{ "sent": true }`. |

---

## Getting Started (Local Development)

### Prerequisites

- **Node.js 24+** and `npm`
- **PostgreSQL** (Neon or a local Docker container named `sitesense-postgres`)
- **Redis** (Redis Cloud or a local Docker container named `sitesense-redis`)
- **Groq API Key** (required — audits fail during the `explaining` stage without `GROQ_API_KEY`)
- **Resend API Key** (optional — only needed for `POST /scans/:id/email`)

### Setup

```bash
cd sitesense-api
npm install
npx playwright install chromium
cp .env.example .env
# Edit .env with your database, Redis, Groq, and (optional) Resend credentials
npx prisma generate
npx prisma migrate deploy   # or `npx prisma migrate dev` when modifying schema locally
npm run start:dev
```

> **Note:** `npm run start:dev` triggers `prestart:dev` (`scripts/ensure-services.mjs`). If `DATABASE_URL` or `REDIS_URL` points to localhost, it automatically starts Docker Desktop (on Windows) and the `sitesense-postgres` / `sitesense-redis` containers. When remote URLs are configured in `.env`, Docker is skipped automatically.

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `DATABASE_URL` | Yes | — | Pooled PostgreSQL connection string used by Prisma at runtime. |
| `DATABASE_URL_UNPOOLED` | Yes | — | Direct PostgreSQL connection string used by Prisma migrations. |
| `REDIS_URL` | Yes* | — | Redis connection URI (`redis://` or `rediss://`) for BullMQ and daily quota. |
| `REDIS_HOST` | No | `127.0.0.1` | Fallback Redis host when `REDIS_URL` is not set. |
| `REDIS_PORT` | No | `6379` | Fallback Redis port when `REDIS_URL` is not set. |
| `GROQ_API_KEY` | Yes | — | API key for Groq AI explanations. |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Groq model identifier used for explanations. |
| `GROQ_API_URL` | No | `https://api.groq.com/openai/v1/chat/completions` | Override Groq chat completions endpoint. |
| `EXPLAINER_BATCH_SIZE` | No | `6` | Number of `FindingGroup` items sent per Groq request. |
| `RESEND_API_KEY` | Email only | — | API key for Resend email delivery. |
| `RESEND_FROM` | No | `SiteSense <onboarding@resend.dev>` | Sender address for report emails. |
| `FRONTEND_URL` | No | `http://localhost:3000` | Frontend base URL (used for CORS fallback and links in summary emails). |
| `CORS_ORIGIN` | No | `FRONTEND_URL` / `http://localhost:3000` | Comma-separated list of allowed CORS origins. |
| `PORT` | No | `3000` | HTTP server port (Docker exposes `10000`). |
| `NODE_ENV` | No | `development` | Enables `Strict-Transport-
Security` header when set to `production`. |
| `TRUST_PROXY` | No | `false` | Set to `true` behind a reverse proxy so `req.ip` reflects the real client IP. |
| `SCAN_RATE_LIMIT_MAX` | No | `3` | Maximum audits per IP per UTC day. |
| `EMAIL_RATE_LIMIT_MAX` | No | `5` | Maximum email report requests per IP per window. |
| `EMAIL_RATE_LIMIT_WINDOW_MS` | No | `900000` | Rate-limit window for `POST /scans/:id/email` in milliseconds (15 min). |

\* Either `REDIS_URL` or `REDIS_HOST`/`REDIS_PORT` must point to a reachable Redis instance.

---

## Testing, Linting & Building

Run these commands inside `sitesense-api/`:

```bash
npm test            # Run unit tests (Vitest)
npm run test:watch  # Watch mode
npm run test:cov    # Unit tests with coverage
npm run test:e2e    # Run end-to-end tests
npm run lint        # Type-aware lint (Oxlint)
npm run format      # Format source & tests (Prettier)
npm run build       # Compile TypeScript to dist/
```

---

## Docker Deployment

The production image in [`sitesense-api/Dockerfile`](sitesense-api/Dockerfile) uses `node:24-bookworm-slim`, installs OpenSSL, CA certificates, and Playwright's Chromium binary, exposes port `10000`, and runs database migrations automatically on startup (`npx prisma migrate deploy && node dist/main.js`).

```bash
docker build -t sitesense-api ./sitesense-api
docker run -p 10000:10000 --env-file ./sitesense-api/.env -e PORT=10000 sitesense-api
```
