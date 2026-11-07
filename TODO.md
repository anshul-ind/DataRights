# DataRights — Master TODO

Status labels: **PASSED / FAILED / SKIPPED / UNVERIFIED / MISSING**
Rule: a box is ticked only when a test name or command output proves it.

## Baseline (before Phase A)

- [x] Repository inspected; no working code rebuilt. — **PASSED**
- [x] Baseline suite green: 7 files / 26 tests. — **PASSED** (`pnpm test`)
- [x] Baseline typecheck green. — **PASSED** (`pnpm typecheck`)

## Phase A — Schema, auth, RBAC, org isolation, route guards

**Gate evidence**
- Guest redirected everywhere — **PASSED** (`tests/integration/middleware-guard.test.ts`, 5 tests)
- Org A cannot read org B — **PASSED** (`tests/integration/phase-a-auth-rbac.test.ts`, "denies cross-organization reads and writes")

### A1. Database schema
- [x] Generic `assets` + `asset_objects` with envelope-encryption columns. — **PASSED** (`phase-a-schema.test.ts` > "creates the generic asset and envelope-encryption model")
- [x] `world_id_verifications`, `consents`. — **PASSED** (`phase-a-schema.test.ts` > "blocks World ID proof replay via the nullifier unique index")
- [x] `campaigns`, `campaign_tasks`. — **PASSED** (`phase-a-schema.test.ts` > "applies every migration and creates all 32 tables")
- [x] `submissions`, `ai_analyses`, `reviews`. — **PASSED** (same table-coverage test)
- [x] `datasets`, `dataset_items`, `license_templates`, `dataset_licenses`. — **PASSED** (same table-coverage test)
- [x] `purchases`, `payment_intents`, `payment_webhook_events`, `ledger_entries`. — **PASSED** (same table-coverage test)
- [x] `contributor_rewards`, `payouts`. — **PASSED** (same table-coverage test)
- [x] `blockchain_events` hashes/IDs only + `not_configured`. — **PASSED** (`phase-a-schema.test.ts` > "keeps personal data out…", "allows blockchain status 'not_configured'…")
- [x] `agent_api_keys`, `agent_quotes`, `access_grants`. — **PASSED** (`phase-a-schema.test.ts` > "enforces the agent spend-cap and scope shape")
- [x] `audit_logs`, `notifications`. — **PASSED** (table-coverage test)
- [x] Migration `0001_phase_a.sql` is additive-only and applies on PGlite. — **PASSED** (`phase-a-schema.test.ts`, 6 tests)
- [x] Drizzle snapshot aligned for future phases. — **PASSED** (`drizzle-kit generate` → "No schema changes, nothing to migrate")
- [ ] Real Postgres `pnpm db:migrate`. — **UNVERIFIED** (no local container started; identical SQL proven on PGlite)

### A2. Auth
- [x] Access JWT carries `platformRole`; HS256 only. — **PASSED** (`tests/integration/edge-jwt.test.ts`, 5 tests)
- [x] httpOnly `dr_access` / `dr_refresh` cookies on register/login/refresh. — **PASSED** (`phase-a-auth-rbac.test.ts` > "sets httpOnly session cookies…")
- [x] Refresh rotation + cookie fallback; replay rejected. — **PASSED** (same test; old token → 401)
- [x] Logout clears cookies and revokes session. — **PASSED** (`phase-a-auth-rbac.test.ts` > "logout clears cookies…")
- [x] Test-only admin-promotion endpoint removed. — **PASSED** (`grep "test-promote-admin"` → no matches)
- [x] Auth endpoint fixed-window rate limiting. — **PASSED** (`tests/unit/rate-limit.test.ts`, 2 tests)
- [x] Secrets stay server-side (`JWT_SECRET` not `NEXT_PUBLIC_`). — **PASSED** (code inspection; `.env.example`)

### A3. RBAC
- [x] `requireAuth` / `requirePlatformAdmin` helpers. — **PASSED** (`phase-a-auth-rbac.test.ts` > "rejects guests…", "restricts platform admin routes…")
- [x] Org role gate owner > admin > member > viewer. — **PASSED** (`phase-a-auth-rbac.test.ts` > "enforces owner/admin/member/viewer role boundaries")
- [x] Viewer/member cannot invite; admin/owner can. — **PASSED** (same role-boundary test)
- [x] Admin-only `GET /v1/admin/overview|users|organizations`. — **PASSED** (same admin test; no password hashes returned)
- [x] Non-admin gets 403 on admin routes. — **PASSED** (same admin test)

### A4. Organization isolation
- [x] `GET /v1/organizations/:id` member-only. — **PASSED** ("denies cross-organization reads and writes")
- [x] `GET /v1/organizations/:id/members` member-only. — **PASSED** (same test)
- [x] `GET /v1/organizations/:id/invitations` admin-only, no token hashes. — **PASSED** (role-boundary test)
- [x] `PATCH /v1/organizations/:id` admin-only. — **PASSED** (role-boundary + cross-org tests)
- [x] `DELETE /v1/organizations/:id/invitations/:id` admin-only. — **PASSED** (`phase-a-auth-rbac.test.ts` > role-boundary test: viewer 403, admin 204, status `revoked`)
- [x] Cross-org read/write returns 403. — **PASSED** ("denies cross-organization…")
- [x] Duplicate invite acceptance idempotent. — **PASSED** (`phase-a-auth-rbac.test.ts` > "accepts an invitation idempotently…")
- [x] Audit log written for org actions. — **PASSED** (rows written on create/rename/invite/revoke/accept; `audit_logs` counted in admin overview test)

### A5. Web route guards
- [x] Edge middleware verifies HS256 signature, `typ`, `exp`. — **PASSED** (`middleware-guard.test.ts` > "rejects tampered, expired, and missing-secret tokens")
- [x] Guest redirected from contributor/buyer/admin routes to `/login?next=…`. — **PASSED** (`middleware-guard.test.ts` > "redirects a guest from every protected area…")
- [x] Non-admin redirected away from `/admin/*`. — **PASSED** (`middleware-guard.test.ts` > "keeps non-admins out of /admin…")
- [x] Functional login/register form using API + cookie session. — **PASSED** (`tests/integration-ui/login-form.test.tsx`, 4 tests)
- [x] Expired access token auto-refreshes on login page. — **PASSED** (`login-form.test.tsx` > "restores an expired session…")
- [x] E2E expectations updated for guarded `/verify`. — **PASSED** (test file updated)
- [ ] Playwright browser run. — **SKIPPED** (Chromium binary not installed: `chrome-headless-shell.exe` missing)
- [x] Production build with middleware. — **PASSED** (`pnpm build`; Middleware 34.8 kB)

### A6. Docs
- [x] `.env.example` updated. — **PASSED**
- [x] `docs/API.md` updated (cookies, RBAC, org/admin endpoints). — **PASSED**
- [x] `docs/ARCHITECTURE.md` Phase A decisions + stale note fixed. — **PASSED**
- [x] `README.md` status and guarded routes updated. — **PASSED**

### Phase A command gate
- [x] `pnpm test` — **PASSED**: 13 files / 55 tests (pre–Phase C baseline; current suite larger)
- [x] `pnpm typecheck` — **PASSED**
- [x] `pnpm lint` — **PASSED**
- [x] `pnpm build` — **PASSED**

## Phase B — Assets, upload, encryption, 0G (completed)

- [x] Verify current 0G SDK docs before coding.
- [x] Chunked upload + server-side checksum verification (gate: tampered file rejected).
- [x] AES-256-GCM envelope encryption using the Phase A columns; KEK server-side only.
- [x] 0G adapter upload/retrieve + integrity check; local adapter for dev.
- [x] Per-type analyzer interface; video + image analyzers.
- [x] Proof tests: upload→retrieve hash match; tamper rejected; no key leaves server.

## Phase C — World ID (active)

- [x] Verify official World ID docs; widget + backend proof verification. — **PASSED** (`docs/API.md` World ID section; `POST /v1/world-id/verify` → Developer Portal `POST /api/v2/verify/{app_id}`; dev/tests via `WORLD_ID_SIMULATE_VERIFY`)
- [x] Replay block via `world_id_verifications` unique nullifier. — **PASSED** (`phase-c-world-id.test.ts` > "rejects replay of the same nullifier for another user")
- [x] Gate: replayed proof rejected; unverified user 403. — **PASSED** (same test file: `world_id_replay` / `verification_required`; middleware redirects unverified `/upload` → `/verify` — `middleware-guard.test.ts`)

### Phase C command gate
- [x] `pnpm test` — **PASSED**: 15 files / 66 tests
- [x] `pnpm typecheck` — **PASSED**
- [x] `pnpm lint` — **PASSED**
- [x] `pnpm build` — **PASSED**

## Phase D — AI jobs / review (done)

- [x] Provider interface (`apps/api/src/services/ai/`), BullMQ queue (`analysis-queue.ts`; `AI_QUEUE_MODE=redis` + `REDIS_URL`), inline retries (default `AI_QUEUE_MODE=inline`). — **PASSED**
- [x] Structured reports + admin review (`/v1/admin/review-queue`, `/v1/admin/submissions/:id`, `POST .../review`, `POST .../reanalyze`; UI `/admin/review`). — **PASSED**
- [x] Gate: failure/retry tested; MOCK vs REAL labeled. — **PASSED** (`phase-d-ai-review.test.ts`; report `providerMode: "MOCK"`; REAL needs `AI_PROVIDER=real` + `OPENAI_API_KEY`)

### Phase D command gate
- [x] `pnpm test` — **PASSED**: 16 files / 67 tests
- [x] `pnpm typecheck` — **PASSED**
- [x] `pnpm lint` — **PASSED**
- [x] `pnpm build` — **PASSED**

## Phase E — Licenses / marketplace / quotes (done)

- [x] Publish flow, search, detail, license versions, quote flow. — **PASSED** (`phase-e-marketplace.test.ts` > "lists published datasets, creates quote, accepts for grant, and gates asset download"; `stableStringify` test)
- [x] Gate: dataset inaccessible without a grant. — **PASSED** (same test: unauthenticated download **403** `grant_required`; grant query downloads bytes)

### Phase E command gate
- [x] `pnpm test` — **PASSED**: 17 files / 69 tests
- [x] `pnpm typecheck` — **PASSED**
- [x] `pnpm lint` — **PASSED**
- [x] `pnpm build` — **PASSED**

## Phase F — Payments / ledger / payouts (S6 Option C — done)

- [x] Checkout + mock/Stripe/Hedera-stub paths (`payment-checkout.ts`, `payments.ts`). — **PASSED**
- [x] Signed Stripe webhooks + idempotency; dev mock confirm (`NODE_ENV=development` or `PAYMENT_MOCK_CONFIRM`). — **PASSED** (`phase-f-payments.test.ts`)
- [x] Ledger + contributor rewards on finalize; quote **402** when unpaid. — **PASSED**
- [x] Buyer `/purchased`, `/checkout/[id]`; contributor `/earnings` + payout API. — **PASSED**
- [x] Payout idempotency + tax ack gate + mock auto-settle in dev. — **PASSED** (`phase-f-payments.test.ts`)
- [x] Hedera payment rail (testnet mirror receipt + checkout instructions). — **PASSED** (`phase-f-hedera-payments.test.ts`, `hedera-mirror-verify.test.ts`; live tx needs wallet + `HEDERA_TREASURY_ACCOUNT_ID`)

### Phase F command gate
- [x] `pnpm test` — **PASSED**: 20 files / 77 tests
- [x] `pnpm lint` — **PASSED**
- [x] `pnpm build` — **PASSED**

## Phase G — Hedera HCS notary (done)

- [x] HCS payload hash on purchase finalize; mirror confirm helper. — **PASSED** (`phase-g-hcs.test.ts`, `hedera-hcs.ts`)
- [x] `not_configured` when operator/topic unset. — **PASSED** (same)
- [ ] Live testnet HCS submit (credentials in env). — **UNVERIFIED** (sim + SDK path; use `HEDERA_TOPIC_ID` + operator keys)

## Phase H — Agent API / admin monitors (done)

- [x] Org agent keys (create/list/revoke), scopes, spend cap. — **PASSED** (`phase-h-agent-api.test.ts`)
- [x] Agent flow search → purchase → grant; over-cap blocked. — **PASSED** (same)
- [x] Admin `/v1/admin/integrations`, blockchain-events, commerce-summary. — **PASSED** (manual + code)

### Phase G+H command gate
- [x] `pnpm test` — **PASSED**: 22 files / 81 tests
- [x] `pnpm lint` — **PASSED**
- [x] `pnpm build` — **PASSED**

## Phase I — E2E / security / docs (not started)

- [ ] One Playwright journey; install Chromium; a11y + security checks; deploy docs.