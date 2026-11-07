# Sprint 1 — Database and API setup

## Local Postgres (Docker)

```bash
docker compose up -d
```

Connection string (default):

`postgres://postgres:postgres@127.0.0.1:5433/datarights`

## Environment

Copy root [`.env.example`](../.env.example) to `.env` (API reads `process.env`; for local dev you can use `.env` in the repo root with `dotenv` from `apps/api`).

Required for the API:

- `DATABASE_URL`
- `JWT_SECRET` (min 32 characters)

## Migrations

From repo root:

```bash
pnpm db:migrate
```

This runs `drizzle-kit migrate` in `@datarights/database` using `packages/database/migrations/`.

## Run API

```bash
pnpm dev:api
```

Health: `GET http://localhost:3001/health`  
Ready (DB ping): `GET http://localhost:3001/ready`

Versioned routes: **`/v1/...`** — see [API.md](./API.md).
