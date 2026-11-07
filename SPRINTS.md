# DataRights — 8 sprints (TODO + proof gates)

Use with Cursor: `.cursor/rules/datarights.mdc` (**Always apply**) + this file.

**How to use:** One chat per sprint. Send `Start Sprint N`. After the agent’s demo, reply `APPROVED S<N>` or `FIX: <what's wrong>`.

**Priority:** Data + payment core (**S1, S3–S7**) must not be blocked by UI polish (**S2**). S2 can run **in parallel** once S1 schema/auth baseline exists, but **Phase A gate** (below) is satisfied by S1 + tests, not by landing polish.

**Track work in `TODO.md`:** tick an item only with proof (exact test name + `pnpm test` line, or command output).

---

## Sprint ↔ engineering phase map

| Sprint | Engineering phase | What ships |
|--------|-------------------|------------|
| **S1** | **A** — schema, auth, RBAC, org isolation, route guards | Drizzle tables + migrations; sessions; middleware; org isolation tests |
| **S2** | **UI** (parallel) — design system + pages | Tokens, shells, landing, marketplace UI, states; does **not** replace A gate |
| **S3** | **B** — assets, upload, encrypt, 0G | Chunked upload, envelope crypto, storage adapters, integrity |
| **S4** | **C + D** — World ID; AI jobs + admin review | IDKit + verify + replay; BullMQ + AI port + review queue |
| **S5** | **E** — licenses, datasets, marketplace, quotes | Templates, publish, DB search, quote API |
| **S6** | **F** — payments, ledger, rewards | Stripe + Hedera per payment policy; webhooks; grants after pay |
| **S7** | **G + H** — Hedera HCS + mirror; agent API + admin | Topic writes, mirror verify; org API keys, spend caps, admin monitors |
| **S8** | **I** — E2E, security, a11y, docs | Full journey Playwright; headers; dependency audit; deploy docs |

**Proof gates A–I** (detailed) are in [Build order with proof gates](#build-order-with-proof-gates-summary) at the bottom.

---

## Payment rails (choose one; default locked for prompts)

Pick the **primary** buyer/settlement path. The codebase uses **one** payment port interface; implementations can coexist behind it.

| Option | Primary rail | When to use |
|--------|----------------|-------------|
| **A** | **Stripe test mode only** (Checkout/Payment Intent + webhooks) | Fiat-first MVP; defer on-chain settlement |
| **B** | **Hedera testnet only** (HBAR / token transfer + mirror verify) | Crypto-native; no card PSP in v1 |
| **C (recommended)** | **Both:** Stripe (test) as primary checkout **+** Hedera testnet for settlement/notary leg where configured | Matches PRD “quote → pay → grant”; one adapter, dual backends |

**Default for this repo unless you change this file:** **Option C** — Stripe (test) + Hedera (testnet) under one idempotent payment + ledger flow; unconfigured env → **DEV MODE** labels only.

---

## ROLE & precedence

Senior full-stack + Web3 engineer. Continue the existing DataRights repo (Phase 0/1 done, audit complete). Never rebuild working code. Read PRD and `DESIGN.md` by path; don't re-print them. **Precedence: `DESIGN.md` > this file.**

**Product:** AI data marketplace. **Tagline:** "Your Data. Your Rights. Your Rewards."

---

## FLOW

Contributor logs in -> World ID verify -> uploads any asset (video, image, audio, document) -> picks license -> file encrypted + stored on 0G -> AI quality check -> admin approves -> Hedera records license/provenance hash -> buyer org (or its AI agent) gets a quote -> pays -> receives a short-lived decryption grant -> contributor earns -> requests payout.

---

## ROLES

contributor | org_owner/org_admin/org_member | platform_admin/finance_admin (admin never self-signup). Guests: only public pages.

- Guest on protected route -> `/login?next=...`, API **401**.
- Unverified contributor -> **403** verification_required.
- Cross-role -> **403**.
- Org A never sees org B. Enforce on backend **and** Next middleware.

---

## DECISIONS (fixed)

- Generic `assets` model + per-type analyzer interface (video/image first).
- Envelope-encrypt before 0G; keys server-side; access only via short-lived grants after verified payment.
- Hedera = hashes/IDs only, never personal data; verify via mirror node.
- World ID: official IDKit + backend verify; store nullifier/level/time; unique constraint blocks replay.
- Payments: one adapter interface; default **Stripe test + Hedera testnet** (see [Payment rails](#payment-rails-choose-one-default-locked-for-prompts)); signed webhooks, idempotency, state machine, double-entry ledger.
- AI agents: org-scoped API keys with scopes + spend caps; flow = search -> quote -> pay -> grant; all audit-logged.
- Check current official docs for World ID, 0G SDK, Hedera SDK, Stripe before coding each. Don't rely on memory.
- Missing credentials -> adapter + clearly labeled **DEV MODE**. Never invent hashes, never show dev mode as real.

---

## WORKFLOW RULES

- Work **ONE sprint per chat**. Keep `TODO.md`; tick only with proof (test name or command output).
- **TDD:** unit / integration-ui / integration (API+PGlite) / Playwright.
- Every sprint: `pnpm test && pnpm lint && pnpm build` must pass; Next.js "1 Issue" badge and browser console must show zero errors; light + dark on every page touched.
- **UI GATE (every sprint):** Playwright screenshots at 375/768/1280, light and dark, saved to `reports/sprint-N/`. No overflow, no layout shift, no placeholder text ("Phase 0", "Landing shell"), loading/empty/error/success states present, all nav links and buttons resolve.
- No secrets in frontend. Mock providers separate from real adapters.
- No push, deploy, history rewrite, destructive DB ops without approval.
- Don't re-print files; batch tool calls; install shadcn in small batches.

---

## SPRINTS (exact TODO lists)

### S1 FOUNDATION + AUTH — *Phase A*

1. [ ] **Dev overlay:** Open Next.js **“1 Issue”** on `localhost:3000`, record exact message in sprint report, fix, re-verify badge clear  
2. [ ] **Theme:** `next-themes` (or equivalent) **light + dark** on `<html>`; Sonner follows theme; no hydration errors  
3. [ ] **Schema:** Drizzle migrations for all product tables: `users` (if missing fields), `sessions`, `orgs`, `org_members`, `invites`, `assets`, `storage_objects`, `consent_records`, `ai_reports`, `reviews`, `datasets`, `dataset_assets`, `licenses`, `license_versions`, `purchases`, `payments`, `ledger_entries` (double-entry), `rewards`, `payouts`, `blockchain_events`, `agent_api_keys`, `notifications`, `audit_logs` (adjust names to match PRD; document in report)  
4. [ ] **Password auth:** signup/login/logout — **Argon2id**, httpOnly **cookie** session, **CSRF** for mutating routes, **rate limit** + lockout on login  
5. [ ] **Email:** verify + reset flows; **dev mailer** clearly labeled (e.g. logs link to console)  
6. [ ] **RBAC:** role enums per PRD; **Next.js middleware** + API guards; pages **`/401`**, **`/403`** (verification_required, wrong role)  
7. [ ] **Orgs:** create org, **invite** with token + expiry + role accept flow  
8. [ ] **Seed:** `platform_admin` + sample org/users (script + docs)  
9. [ ] **Ops:** `GET /api/health` (or app equivalent), OpenAPI export or route list in README, `docker compose` + **`.env.example`** (no secrets)  

**GATE (Phase A):** unauthenticated guest **cannot** reach any protected UI/API (redirect `login?next=` / **401**); **role-matrix** integration test; **org A cannot read org B** (IDOR test); cross-role **403** where applicable.

**Report labels:** for each item above: **PASSED / FAILED / SKIPPED / UNVERIFIED / MISSING** + proof line.

---

### S2 UI SYSTEM + LANDING + LAYOUTS — *parallel UI track*

1. [ ] **Tokens + primitives:** shared card, table, filters, dialog, form, badge, chart, **skeleton**, **empty**, **error**, **success**  
2. [ ] **Landing:** sticky blur nav, hero (tagline + dual CTA), animated gradient + floating dataset cards, trust strip, 3-step how-it-works, contributor/buyer tabs, dataset previews (fixtures), quality/licensing explainer, FAQ, final CTA, footer — **no** “Phase 0” / “Landing shell” placeholder copy  
3. [ ] **Auth pages:** login/signup/forgot polished, wired to S1 APIs when ready  
4. [ ] **Marketplace UI:** left filter sidebar, pill chips, sort, dataset cards (fixtures OK)  
5. [ ] **Layouts:** contributor / buyer / admin routes use design system; PRD pages have **real section content** (fixtures temporary)  
6. [ ] **Motion:** `motion/react` only, 150–400ms ease-out, transform/opacity only, **prefers-reduced-motion** respected, CLS &lt; 0.1 on landing  

**GATE:** Landing Lighthouse **Perf ≥ 90**, **A11y ≥ 95**; **axe** zero critical; **UI GATE** (screenshots 375/768/1280 × light/dark → `reports/sprint-2/`).

---

### S3 ASSETS + UPLOAD + ENCRYPTION + 0G — *Phase B*

1. [ ] **Asset model:** MIME/type, size caps, contributor/org ownership, state enum  
2. [ ] **Upload API:** chunked upload, progress metadata, **retry**, server-side **SHA-256** of plaintext stream  
3. [ ] **Crypto:** envelope encryption before storage; **keys server-side** only (KMS/dev stub labeled)  
4. [ ] **Storage:** adapter — **local** (labeled `LOCAL_DEV`) + **0G** (official SDK, **DEV MODE** if no creds)  
5. [ ] **Integrity:** store root hash + storage ref; download path verifies hash; **tamper** = reject  
6. [ ] **UI:** contributor upload — drag/drop, progress, error/retry (uses S3 APIs)  

**GATE (Phase B):** upload → retrieve → **hash matches**; **tampered** blob rejected; ciphertext on 0G **not** readable as original file without decrypt grant path.

---

### S4 WORLD ID + CONTRIBUTOR FLOW + AI + REVIEW — *Phases C + D*

1. [ ] **World ID:** IDKit widget + backend verify (official docs); store **nullifier**, **level**, **time**; **UNIQUE(nullifier)** replay block; **403** `verification_required` for gated contributor actions; **DEV MODE** if no app id  
2. [ ] **Onboarding / profile** (post-verify)  
3. [ ] **Campaigns / tasks** (minimal list + status)  
4. [ ] **Consent + license pick:** GDPR basis, retention, withdraw/delete path + license choice on upload  
5. [ ] **AI:** provider **interface**; jobs for clarity/resolution/activity/metadata/dup; **BullMQ** + retries + DLQ; output rows in `ai_reports`; **MOCK** vs **REAL** label in UI/API  
6. [ ] **Admin review:** approve/reject; contributor **status** surface  

**GATE (C+D):** verified path → AI report → admin approve; **unverified** blocked; **replayed** World ID proof rejected; **AI failure** → retry then DLQ test.

---

### S5 LICENSES + DATASETS + MARKETPLACE + QUOTES — *Phase E*

1. [ ] **License templates** + **versions** + usage restrictions (DB)  
2. [ ] **Dataset:** create from **approved** assets only; publish workflow  
3. [ ] **Marketplace:** search + filters **DB-backed** (remove static fixtures from S2 where duplicate)  
4. [ ] **Dataset detail** + embedded quality summary  
5. [ ] **Quote API:** price, license ref, **expiry** — audit-logged  

**GATE (Phase E):** no asset/file bytes without a **grant**; published listing shows **approved** assets only.

---

### S6 PAYMENTS + LEDGER + REWARDS — *Phase F*

1. [ ] **Checkout:** payment port — **Stripe test** path + **Hedera testnet** path per [Payment rails](#payment-rails-choose-one-default-locked-for-prompts)  
2. [ ] **Webhooks / receipts:** **signed** Stripe webhook verify; Hedera transfer receipt check; **idempotency** keys; purchase **state machine**  
3. [ ] **Grants:** **short-lived** download/decrypt grant **only** after verified success  
4. [ ] **Ledger:** double-entry entries; invariants tested  
5. [ ] **Rewards:** split rules → contributor balance  
6. [ ] **Earnings + payout:** request, status, retry; **KYC/tax** flag before first payout (test labels)  
7. [ ] **Buyer:** purchase history UI/API  

**GATE (Phase F):** forged + replayed webhooks **rejected**; ledger **balances**; duplicate payout **idempotent**.

---

### S7 HEDERA + AGENT API + ADMIN — *Phases G + H*

1. [ ] **HCS:** record license acceptance + purchase/provenance (**hashes only**); persist topic / sequence / tx id / status  
2. [ ] **Mirror:** verify tx; retry pending/fail; **“Not recorded (dev mode)”** when Hedera unset  
3. [ ] **Agent API:** org-scoped keys, **scopes**, **spend cap**, revoke; flow **search → quote → pay → grant**; audit logs  
4. [ ] **Admin console:** users, orgs, submissions, AI quality, datasets, purchases, payments, payouts, Hedera/0G/integration health, audit (finance_admin gated)  

**GATE (G+H):** real testnet tx resolvable on mirror **or** explicit dev label; agent **within budget** succeeds, **over cap** blocked.

---

### S8 HARDENING + RELEASE — *Phase I*

1. [ ] **E2E Playwright:** full journey (signup → login → World ID → upload → AI → approve → publish → pay → download → earn → payout)  
2. [ ] **Security suites:** roles, IDOR, org isolation, webhook forgery, upload failure  
3. [ ] **Hardening:** security headers, input validation, `pnpm audit` / dependency policy  
4. [ ] **UI GATE:** all routes, full screenshot matrix  
5. [ ] **Docs:** README, local + staging, **`integration-status`** page  

**GATE (Phase I):** one **`pnpm test:e2e`** (or documented equivalent) green; **axe** zero critical.

---

## SPRINT END (mandatory, then STOP)

1. Max-10-line report: features, key files, migrations, endpoints, commands run, actual test results, integration status, blockers. Labels only: **PASSED / FAILED / SKIPPED / UNVERIFIED / MISSING**.
2. **MANUAL CHECK** list: 5–8 clicks in the browser, with URL and expected result.
3. Say: `Awaiting APPROVED S<N> or FIX: <issue>`. Do not start the next sprint.

---

## Copy-paste: Start Sprint 1 (kickoff)

```text
Start Sprint 1.

Constraints (do not skip):
- Read PRD and DESIGN.md by path only; do not paste them back. Precedence: DESIGN.md > SPRINTS.md.
- Never rebuild working code. Gap-close; extend.
- Work from SPRINTS.md S1 checklist and TODO.md; tick only with proof (test name or command output).
- Phase A gate only: schema + auth + RBAC + org isolation + Next/API guards. UI polish is S2 and must not block S1 gate tests.
- TDD: extend unit, integration-ui, integration (API+PGlite), Playwright as needed; run pnpm test && pnpm lint && pnpm build.
- No secrets in frontend; no push/deploy/destructive DB without approval; label DEV MODE when credentials missing.

Sprint end: max 10-line report with PASSED/FAILED/SKIPPED/UNVERIFIED/MISSING per deliverable, MANUAL CHECK (5–8 URLs), then stop with: Awaiting APPROVED S1 or FIX: <issue>.
```

---

## BEFORE YOU START

- **Credentials:** World ID app ID, Hedera testnet account, 0G testnet wallet, Stripe test keys ready by **Sprint 4**. Without them the agent builds **DEV MODE** only (labeled).
- **Payment rails:** Confirm **Option A / B / C** in [Payment rails](#payment-rails-choose-one-default-locked-for-prompts). Default is **C** (Stripe test + Hedera testnet under one port).
- **Stall recovery:** Say *continue the current sprint from the first unticked TODO* instead of restarting.

---

## Build order with proof gates (summary)

| Phase | Build | Gate (must be demonstrated) |
|-------|--------|-------------------------------|
| A | Finish schema (~15 missing tables), auth, RBAC, org isolation, route guards | Guest redirected everywhere; org A can’t read org B |
| B | Asset model, chunked upload, encryption, 0G adapter with checksum | Upload, retrieve, hash matches; tampered file rejected |
| C | World ID (widget + backend verify, replay block) | Replayed proof rejected; unverified user gets 403 |
| D | AI provider interface, BullMQ jobs, reports, admin review | Failure and retry tested; MOCK vs REAL labeled |
| E | Licenses, dataset publishing, marketplace, quote flow | Dataset can’t be accessed without a grant |
| F | Payments, webhooks, ledger, rewards, payouts | Forged/replayed webhooks rejected; access only after verified payment |
| G | Hedera HCS recording and mirror verification | Real testnet tx visible on mirror; “not recorded” when unconfigured |
| H | Agent API (keys, budgets, quotes), admin monitors | Agent completes purchase within budget |
| I | E2E, security, a11y, deploy docs | One Playwright run covers the whole journey |
