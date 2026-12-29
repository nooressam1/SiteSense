# sitesense-api

Backend API and asynchronous worker service for **SiteSense**, built with NestJS 12, Playwright, axe-core, Lighthouse, BullMQ, Prisma, PostgreSQL, Groq, and Resend.

For full architecture, audit pipeline details, API endpoints, scoring formulas, and environment variables, see the [root README](../README.md).

## Quick Start

```bash
npm install
npx playwright install chromium
cp .env.example .env
# Fill in DATABASE_URL, DATABASE_URL_UNPOOLED, REDIS_URL, GROQ_API_KEY (and optional RESEND_API_KEY)
npx prisma generate
npx prisma migrate deploy
npm run start:dev
```

`npm run start:dev` runs `scripts/ensure-services.mjs` first, which automatically starts local `sitesense-postgres` and `sitesense-redis` Docker containers when `.env` points to localhost and skips Docker when remote URLs are configured.

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run start:dev` | Start API + BullMQ workers in watch mode (runs `prestart:dev`). |
| `npm run start` | Start API + workers once. |
| `npm run start:prod` | Run compiled production build (`node dist/main`). |
| `npm run build` | Compile TypeScript via Nest CLI into `dist/`. |
| `npm test` | Run unit tests with Vitest. |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run test:cov` | Run unit tests with coverage report. |
| `npm run test:e2e` | Run end-to-end tests (`vitest.config.e2e.ts`). |
| `npm run lint` | Run type-aware linting with Oxlint. |
| `npm run format` | Format `src/` and `test/` with Prettier. |

## Database Migrations

```bash
npx prisma generate        # Regenerate Prisma Client
npx prisma migrate dev     # Create/apply migrations locally
npx prisma migrate deploy  # Apply committed migrations in production
```

## Docker

The [`Dockerfile`](./Dockerfile) builds on `node:24-bookworm-slim`, installs Chromium for Playwright/Lighthouse, exposes port `10000`, and runs `npx prisma migrate deploy && node dist/main.js` on startup.

```bash
docker build -t sitesense-api .
docker run -p 10000:10000 --env-file .env -e PORT=10000 sitesense-api
```
