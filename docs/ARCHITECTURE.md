# Architecture decisions

## Sprint 1 (2025-11-06)

**Repo layout:** Introduced a **partial pnpm workspace** without moving the Next.js app:

- `packages/database` — Drizzle schema, migrations, `createDb()` for Postgres
- `packages/shared` — shared env parsing (Zod)
- `apps/api` — Fastify HTTP API (`/v1/*`)

The **web app remains at the repository root** (`src/app`, Next.js) to avoid churn to existing Phase 0 routes and CI-style scripts. A future sprint may move it to `apps/web` once coordinated.

**Rationale:** Delivers Sprint 1 (API + DB + auth) with minimal risk to working Next shells; Turborepo and `apps/web` migration stay optional.

## Phase A (2026-11-07)

**Schema first.** The database now models the whole product so later phases are
additive, not rewrites: 32 tables across identity, supply, generic assets,
review, licensing/marketplace, commerce, rewards, chain audit, agent buyers,
and ops. `0001_phase_a.sql` is additive-only over `0000_initial.sql`.

**Generic assets, not videos.** `assets` carries type/mime/size/checksum;
per-type analyzers sit behind a code interface in Phase B.

**Envelope encryption is structural.** `asset_objects` stores a wrapped per-file
DEK plus wrap/file IVs and auth tags. The KEK never enters the database. Access
to decryption is granted only through short-lived `access_grants` issued after a
verified payment.

**Chain gets hashes and IDs only.** `blockchain_events` has no user, email, or
IP columns. `not_configured` is a first-class status, so an unconfigured Hedera
integration can never masquerade as a real transaction.

**Auth.** HS256 access JWT (15 min) with a `platformRole` claim; opaque rotating
refresh token hashed at rest. Register/login/refresh set httpOnly cookies for
the web app; API clients can keep using bearer tokens. Rate limiting is
in-process for now (Redis when the API scales horizontally).

**Two-layer route protection.** Next.js edge middleware verifies the HS256
signature, `typ`, and `exp` before rendering contributor/buyer/admin routes, and
requires the `platform_admin` claim for `/admin/*`. The API remains the
authorization authority: it re-reads the user and membership from Postgres on
every request.

**Organization isolation is a query property.** Org reads go through a SQL join
on `organization_memberships`, so a non-member gets 403 and cannot fetch an org
by guessing its id. Role gates are owner > admin > member > viewer.

**Design reference.** `DESIGN.md` is checked in and remains the UI source of
truth (tokens: warm off-white `#FBFAF6`, black pill actions, indigo `#4F46E5`).
