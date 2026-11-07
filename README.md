# DataRights

Contributors upload human-activity data; buyer organizations and their AI agents
license verified datasets.

- **Web (Next.js):** public marketing pages + guarded contributor/buyer/admin apps under `src/app/`
- **API (Fastify):** `apps/api` — health, auth (cookies + bearer), `/v1/me`, organization RBAC, platform admin
- **Database:** Drizzle schema in `packages/database` — 32 tables, migrations in `packages/database/migrations`

Integrations: **World ID** (verify + upload gate) and **Phase B assets** (chunked
upload, encryption) are implemented. **Hedera**, **Stripe/Hedera payments**,
and **AI job workers** are still stubs; unconfigured Hedera status is
`not_configured` rather than a fake transaction.

## Prerequisites

- [Node.js](https://nodejs.org/) LTS
- [pnpm](https://pnpm.io/) 9.x

## Setup

```bash
pnpm install
copy .env.example .env.local
pnpm db:migrate
docker compose up -d   # local Postgres on 5433
```

The API loads env from the **repo root** (`.env` / `.env.local`) as well as
`apps/api/.env`, so `pnpm dev` inside `apps/api` still picks up root `.env.local`.

Minimum API env: `DATABASE_URL`, `JWT_SECRET` (32+ chars). Web guard also reads
`JWT_SECRET`. The Next app can call the API through same-origin **`/api/v1`** (set
`API_PROXY_TARGET` or `NEXT_PUBLIC_API_URL` to your Fastify base URL, default
`http://127.0.0.1:3001`).

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Next.js dev server |
| `pnpm dev:api` | Fastify API (`apps/api`) with hot reload |
| `pnpm build` | Production build |
| `pnpm start` | Run production build |
| `pnpm typecheck` | Root Next + workspace packages |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest: unit, integration-ui, integration (API + PGlite) |
| `pnpm test:e2e` | Playwright (Chromium) |
| `pnpm db:generate` | Generate a Drizzle migration |
| `pnpm db:migrate` | Apply migrations to `DATABASE_URL` |

## Routes

Public: `/`, `/how-it-works`, `/about`, `/login`, `/datasets`, `/datasets/[id]`.

Guarded (guest → `/login?next=…`): `/contributor`, `/verify`, `/upload`,
`/contributions`, `/earnings`, `/purchased`, `/account`, `/checkout/[id]`.
Contributors without World ID (JWT claim `worldIdVerified`) are redirected from
`/upload` to `/verify?next=…`.

Admin only (non-admin → `/`): `/admin`, `/admin/review`, `/admin/proofs`.

`GET /api/health` returns `{ "ok": true }`.

## Phase A status (2026-11-07)

- Schema expanded to 32 tables: assets + envelope encryption, campaigns,
  submissions, AI analyses, reviews, datasets, licenses, purchases, payments,
  ledger, rewards, payouts, blockchain events, agent keys/quotes/grants, audit
  logs, notifications.
- Auth: HS256 JWT with `platformRole`, rotating hashed refresh tokens, httpOnly
  cookies, logout revocation, per-IP rate limit.
- RBAC: owner/admin/member/viewer gates; platform-admin-only routes.
- Org isolation: membership is part of every org read query; cross-org access is 403.
- Web: edge middleware verifies the JWT and blocks guests/admin routes; functional
  login/register form with session restore.

See [docs/API.md](docs/API.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
`TODO.md` tracks phases and proof.

## What is not wired yet

- Phase E/F/G/H: marketplace, payments, Hedera, agent API
- Seed data for the marketplace UI
