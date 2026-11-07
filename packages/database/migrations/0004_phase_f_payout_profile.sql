ALTER TABLE "contributor_profiles" ADD COLUMN IF NOT EXISTS "payout_tax_acknowledged_at" timestamptz;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN IF NOT EXISTS "idempotency_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payouts_contributor_idempotency_unique" ON "payouts" ("contributor_user_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL;
