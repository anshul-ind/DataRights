# DataRights API

Base URL: `http://localhost:3001` (configure with `API_HOST` / `API_PORT`).

All versioned routes are under **`/v1`**.

## Session model

- **Access token:** JWT (HS256), 15 min default, sent as
  `Authorization: Bearer <token>` by API clients.
- **Claims:** `sub` (user id), `typ: "access"`, `platformRole`, and optional
  `worldIdVerified: true` after World ID has been recorded for that user.
  Register/login/refresh mint a token with `worldIdVerified` when a row exists
  in `world_id_verifications`.
- **Cookies:** register/login/refresh also set `dr_access` and `dr_refresh`
  (`httpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`). The web app
  uses these; the Next.js middleware verifies `dr_access` before rendering a
  protected route.
- **Refresh token:** opaque, rotated on every refresh. A replayed token is
  rejected (401). Logout revokes the session and clears both cookies.
- Browser requests must come from `WEB_ORIGIN`; CORS is allow-listed and
  credentialed.

## Health

| Method | Path | Response |
|--------|------|----------|
| GET | `/health` | `{ ok: true, service: "datarights-api" }` |
| GET | `/ready` | `{ ready: true, database: "up" }` or `503` if DB unreachable |

## Authentication

| Method | Path | Body | Notes |
|--------|------|------|--------|
| POST | `/v1/auth/register` | `{ "email", "password" (min 8) }` | 201; sets cookies; returns access + refresh |

(`GET /v1/auth/register` is **not** supported — returns **405** with `Allow: POST`; use POST from the login UI.)
| POST | `/v1/auth/login` | `{ "email", "password" }` | 200; sets cookies |
| POST | `/v1/auth/refresh` | `{ "refreshToken"? }` or cookie | Rotates refresh token |
| POST | `/v1/auth/logout` | `{ "refreshToken"? }` or cookie | 204; revokes session, clears cookies |

Auth endpoints are rate limited per IP (`AUTH_RATE_LIMIT_PER_MINUTE`, default
60/min). Exceeding it returns `429` with `Retry-After`.

## World ID (contributors)

Proofs are verified server-side via the World Developer Portal
`POST https://developer.world.org/api/v2/verify/{WORLD_ID_APP_ID}` (see
[Verify (Legacy)](https://docs.world.org/api-reference/developer-portal/verify-legacy)).
Set `WORLD_ID_APP_ID` and `WORLD_ID_ACTION` to match the IDKit widget. For
automated tests, `WORLD_ID_SIMULATE_VERIFY=true` accepts `proof: "simulated_valid_proof"` and skips HTTP.

| Method | Path | Body | Notes |
|--------|------|------|-------|
| GET | `/v1/world-id/status` | — | `{ "verified": boolean }` |
| POST | `/v1/world-id/verify` | `{ "nullifier_hash", "merkle_root", "proof", "verification_level": "orb"\|"device", "action"?, "signal_hash"? }` | Inserts `world_id_verifications` on success; **409** `world_id_replay` if nullifier already used; sets `dr_access` with `worldIdVerified: true` |

## Current user

| Method | Path | Auth |
|--------|------|------|
| GET | `/v1/me` | Bearer or cookie |

```json
{
  "user": { "id": "uuid", "email": "...", "platformRole": "user", "worldIdVerified": false, "createdAt": "..." },
  "memberships": [
    { "organizationId": "uuid", "role": "owner", "name": "...", "slug": "..." }
  ]
}
```

## Organizations (member-scoped)

Every response is derived from a SQL join on membership; a non-member receives
**403** (existing org) or **404** (unknown org). Callers cannot read another
organization by guessing its id.

| Method | Path | Minimum role | Body |
|--------|------|--------------|------|
| POST | `/v1/organizations` | authenticated | `{ "name" }` — creator becomes owner |
| GET | `/v1/organizations/:id` | viewer | — |
| PATCH | `/v1/organizations/:id` | admin | `{ "name" }` |
| GET | `/v1/organizations/:id/members` | viewer | — |
| GET | `/v1/organizations/:id/invitations` | admin | — (never returns token hashes) |
| POST | `/v1/organizations/:id/invitations` | admin | `{ "email", "role": "admin"\|"member"\|"viewer" }` |
| DELETE | `/v1/organizations/:id/invitations/:invitationId` | admin | — |
| POST | `/v1/invitations/accept` | authenticated | `{ "token" }` — email must match |
| POST | `/v1/organizations/:id/resources/test` | viewer | Smoke check for isolation |

Role order: `owner > admin > member > viewer`. Re-accepting an accepted
invitation is a no-op (no duplicate membership).

## Platform administration

Requires `platform_role = platform_admin`; everyone else gets **403**.

| Method | Path | Response |
|--------|------|----------|
| GET | `/v1/admin/overview` | counts: users, organizations, memberships, pendingInvitations, datasets, purchases, auditLogs |
| GET | `/v1/admin/users?limit&offset` | users (never password hashes) |
| GET | `/v1/admin/organizations?limit&offset` | organizations with member counts |

## AI pipeline and review (Phase D)

After an upload completes, the API creates a **`submissions`** row and an **`ai_analyses`** row (`status: queued`), then enqueues work:

- **`AI_QUEUE_MODE=inline`** (default): runs in-process after the HTTP response (with up to 3 retries on failure; final failure → analysis `failed`, asset `quarantined`, submission `needs_review`).
- **`AI_QUEUE_MODE=redis`**: enqueues BullMQ jobs on `asset-analysis`. Run a worker: `pnpm --filter @datarights/api worker:analysis`, or set **`AI_EMBEDDED_WORKER=true`** to run the worker inside the API process (dev only).

**Providers:** `AI_PROVIDER=mock` (deterministic, offline; report JSON includes `providerMode: "MOCK"`) or `AI_PROVIDER=real` (OpenAI Chat Completions; requires **`OPENAI_API_KEY`**; reports include `providerMode: "REAL"`).

| Method | Path | Body |
|--------|------|------|
| GET | `/v1/admin/review-queue?limit&offset&status?` | List submissions in **`needs_review`** or **`analyzing`** by default (`status` filter optional) |
| GET | `/v1/admin/submissions/:submissionId` | Submission, asset, analyses, reviews |
| POST | `/v1/admin/submissions/:submissionId/review` | `{ "decision": "approved"\|"rejected"\|"changes_requested", "notes"? }` |
| POST | `/v1/admin/submissions/:submissionId/reanalyze` | Enqueue a fresh analysis row (admin recovery) |

## Assets (Phase B)

Creating upload sessions, uploading chunks, completing uploads, and cancelling
in-progress sessions require an access token with **`worldIdVerified: true`**
(403 `verification_required` otherwise). Reading assets and running analysis
only require a normal session.

Plaintext file bytes are not returned from a generic metadata route. Use
**`GET /v1/assets/:assetId/download?access_grant=<token>`** with a valid
**`access_grants`** row (403 `grant_required` when the query param is missing
or invalid).

## Marketplace and datasets (Phase E)

**License templates:** migrations seed a default active template
`standard-research-v1` when missing.

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/v1/marketplace/datasets` | — | Query: `q`, `assetType`, `sort`, `limit`, `offset` — **published** only |
| GET | `/v1/marketplace/datasets/:slugOrId` | — | Public detail + quality summary + latest `dataset_licenses` version |
| GET | `/v1/marketplace/license-templates` | — | Active templates (summary fields) |
| POST | `/v1/contributor/datasets` | verified contributor | Create **draft** dataset |
| POST | `/v1/contributor/datasets/:datasetId/items` | verified contributor | Body `{ submissionIds }` — only **approved** submissions with an **approved** review |
| POST | `/v1/contributor/datasets/:datasetId/publish` | verified contributor | Snapshots license → `dataset_licenses`, sets **published** |
| POST | `/v1/organizations/:organizationId/quotes` | member+ | Body `{ datasetId, ttlMinutes? }` — audit `quote.created` |
| POST | `/v1/organizations/:organizationId/quotes/:quoteId/accept` | member+ | Issues **`access_grants`**; production requires a **paid** purchase unless **`DATA_MARKETPLACE_DEV_GRANTS=true`** (tests/local) |

## Payments (Phase F)

Configure **`PAYMENT_PROVIDER`** (`mock` \| `stripe` \| `hedera`). Mock mode is labeled **DEV MODE** and may expose **`POST /v1/payments/mock/confirm`** when **`PAYMENT_MOCK_CONFIRM=true`**.

| Method | Path | Auth | Notes |
|--------|------|------|--------|
| POST | `/v1/organizations/:organizationId/checkout` | member+ | Body `{ datasetId, idempotencyKey }` → pending **purchase** + **payment_intent** |
| GET | `/v1/organizations/:organizationId/purchases` | member+ (viewer ok) | Up to 50 purchases for the org |
| POST | `/v1/payments/mock/confirm` | member+ | Body `{ paymentIntentId }` — **mock provider only**; finalizes payment + ledger + grant |
| POST | `/v1/payments/hedera/confirm` | member+ | Body `{ paymentIntentId, transactionId }` — mirror verify on **testnet/mainnet**; **409** `transaction_replay` |
| POST | `/v1/webhooks/stripe` | Stripe signature | Raw JSON body; **400** on bad signature; idempotent by `provider_event_id` |

Quote accept returns **402** `payment_required` when **`DATA_MARKETPLACE_DEV_GRANTS=false`** and no paid purchase exists for that dataset/org.

Dev finalize: with **`PAYMENT_MOCK_CONFIRM=true`** or **`NODE_ENV=development`**, **`POST /v1/payments/mock/confirm`** completes mock (and Hedera stub) intents.

### Hedera HCS (Phase G)

Purchase finalize enqueues **`blockchain_events`** (`license_purchase`, payload **hash only**). Without `HEDERA_TOPIC_ID` + operator credentials → status **`not_configured`**.

| Method | Path | Auth | Notes |
|--------|------|------|--------|
| GET | `/v1/admin/blockchain-events` | platform_admin | Recent HCS rows |
| GET | `/v1/admin/integrations` | platform_admin | Hedera/storage/payments health labels |

### Org agent API (Phase H)

| Method | Path | Auth | Notes |
|--------|------|------|--------|
| POST | `/v1/organizations/:id/agent-keys` | org owner/admin | Returns one-time `apiKey` (`dr_…`) |
| GET | `/v1/organizations/:id/agent-keys` | org owner/admin | Prefixes only (no secrets) |
| DELETE | `/v1/organizations/:id/agent-keys/:keyId` | org owner/admin | Revoke |
| GET | `/v1/agent/marketplace/datasets` | `X-Agent-Key` / `Bearer dr_…` | Scope `marketplace:read` |
| POST | `/v1/agent/quotes` | agent key | Scope `quote:create` |
| POST | `/v1/agent/purchase` | agent key | Scopes `purchase:create` + `grant:accept`; **402** `spend_cap_exceeded` |

### Contributor earnings & payouts

| Method | Path | Auth | Notes |
|--------|------|------|--------|
| GET | `/v1/contributor/earnings` | contributor | Balance summary + recent payouts |
| POST | `/v1/contributor/payout-profile` | contributor | Body `{ taxAcknowledged: true }` — test KYC/tax gate |
| POST | `/v1/contributor/payouts` | contributor | Body `{ amountCents, idempotencyKey }` — **201** or idempotent **200** |

## Audit

Organization create/rename/invite/revoke/accept actions append a row to
`audit_logs`. IP addresses are hashed; raw addresses are not stored.

## Errors

```json
{ "error": { "code": string, "message"?: string, "details"?: object } }
```

Common codes: `validation_error`, `invalid_credentials`, `invalid_refresh`,
`email_in_use`, `rate_limited`, `forbidden`, `verification_required`,
`unauthorized`, `not_found`, `world_id_replay`, `payment_required`.
