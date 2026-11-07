import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "../../packages/database/src/schema.js";

import { applyMigrations } from "../helpers/apply-schema-pglite";

const EXPECTED_TABLES = [
  "access_grants",
  "agent_api_keys",
  "agent_quotes",
  "ai_analyses",
  "asset_objects",
  "assets",
  "audit_logs",
  "blockchain_events",
  "campaign_tasks",
  "campaigns",
  "consents",
  "contributor_profiles",
  "contributor_rewards",
  "dataset_items",
  "dataset_licenses",
  "datasets",
  "invitations",
  "ledger_entries",
  "license_templates",
  "notifications",
  "organization_memberships",
  "organization_profiles",
  "organizations",
  "payment_intents",
  "payment_webhook_events",
  "payouts",
  "purchases",
  "reviews",
  "sessions",
  "submissions",
  "users",
  "world_id_verifications",
];

describe("Phase A schema (PGlite)", () => {
  let pglite: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    pglite = new PGlite();
    await applyMigrations(pglite);
    db = drizzle(pglite, { schema });
  });

  afterAll(async () => {
    await pglite.close();
  });

  it("applies every migration and creates all 32 tables", async () => {
    const result = await pglite.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'
       order by table_name`,
    );

    const names = result.rows.map((row) => row.table_name);
    expect(names).toEqual(EXPECTED_TABLES);
  });

  it("creates the generic asset and envelope-encryption model", async () => {
    const result = await pglite.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_name = 'asset_objects' order by column_name`,
    );
    const columns = result.rows.map((row) => row.column_name);

    expect(columns).toEqual(
      expect.arrayContaining([
        "wrapped_dek",
        "dek_wrap_iv",
        "dek_wrap_auth_tag",
        "file_iv",
        "file_auth_tag",
        "key_version",
        "checksum_sha256",
      ]),
    );
  });

  it("keeps personal data out of the blockchain event table", async () => {
    const result = await pglite.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_name = 'blockchain_events'`,
    );
    const columns = result.rows.map((row) => row.column_name);

    expect(columns).toEqual(
      expect.arrayContaining([
        "payload_hash",
        "transaction_id",
        "sequence_number",
        "status",
      ]),
    );
    for (const forbidden of ["email", "name", "ip_address", "user_id"]) {
      expect(columns).not.toContain(forbidden);
    }
  });

  it("allows blockchain status 'not_configured' without inventing a tx id", async () => {
    const [event] = await db
      .insert(schema.blockchainEvents)
      .values({
        network: "hedera_testnet",
        eventType: "dataset_provenance",
        payloadHash: "a".repeat(64),
        status: "not_configured",
      })
      .returning();

    expect(event?.status).toBe("not_configured");
    expect(event?.transactionId).toBeNull();
  });

  it("blocks World ID proof replay via the nullifier unique index", async () => {
    const [first] = await db
      .insert(schema.users)
      .values({ email: "first@example.com", passwordHash: "x" })
      .returning({ id: schema.users.id });
    const [second] = await db
      .insert(schema.users)
      .values({ email: "second@example.com", passwordHash: "x" })
      .returning({ id: schema.users.id });

    await db.insert(schema.worldIdVerifications).values({
      userId: first!.id,
      appId: "app_test",
      nullifierHash: "nullifier-1",
    });

    await expect(
      db.insert(schema.worldIdVerifications).values({
        userId: second!.id,
        appId: "app_test",
        nullifierHash: "nullifier-1",
      }),
    ).rejects.toThrow();
  });

  it("enforces the agent spend-cap and scope shape", async () => {
    const rows = await pglite.query<{
      column_name: string;
      is_nullable: string;
    }>(
      `select column_name, is_nullable from information_schema.columns
       where table_name = 'agent_api_keys'
         and column_name in ('spend_cap_cents','spent_cents','scopes','key_hash')`,
    );

    expect(rows.rows).toHaveLength(4);
    for (const row of rows.rows) {
      expect(row.is_nullable).toBe("NO");
    }
  });
});
