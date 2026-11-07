import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .optional()
    .default("development"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .describe("PostgreSQL connection string"),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters")
    .describe("Signing secret for access JWTs"),
  API_HOST: z.string().optional().default("0.0.0.0"),
  API_PORT: z.coerce.number().optional().default(3001),
  AUTH_ACCESS_TTL_SECONDS: z.coerce.number().optional().default(900),
  AUTH_REFRESH_TTL_SECONDS: z.coerce
    .number()
    .optional()
    .default(60 * 60 * 24 * 14),
  /** Comma-separated browser origins allowed to send credentialed requests. */
  WEB_ORIGIN: z.string().optional().default("http://localhost:3000"),
  /** Optional parent domain for cross-subdomain cookies in production. */
  AUTH_COOKIE_DOMAIN: z.string().optional(),
  /** Failed auth attempts allowed per IP per minute. */
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().optional().default(60),

  /* --------------------------- Phase C World ID ---------------------------- */

  /** App ID from the World ID Developer Portal (`app_...`). */
  WORLD_ID_APP_ID: z.string().optional(),
  /**
   * Default action string for cloud proof verification (must match IDKit widget).
   * Example: `datarights-contributor-v1`
   */
  WORLD_ID_ACTION: z.string().optional().default("datarights-contributor-v1"),
  /**
   * Base URL for the Developer Portal API (override only for staging or proxies).
   */
  WORLD_ID_VERIFY_BASE_URL: z
    .string()
    .url()
    .optional()
    .default("https://developer.world.org"),
  /**
   * When true, skips HTTP verification and accepts `simulated_valid_proof`
   * (tests and local dev without portal credentials).
   */
  WORLD_ID_SIMULATE_VERIFY: z
    .string()
    .optional()
    .default("false")
    .transform((s) => s === "true" || s === "1"),

  /* --------------------------- Phase D AI / jobs ---------------------------- */

  /** `mock` = deterministic offline; `real` = OpenAI (requires OPENAI_API_KEY). */
  AI_PROVIDER: z.enum(["mock", "real"]).optional().default("mock"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().optional().default("gpt-4o-mini"),
  /**
   * `inline` runs the worker in-process inside the API (tests, simple dev).
   * `redis` enqueues BullMQ jobs — run `pnpm --filter @datarights/api worker:analysis` beside the API.
   */
  AI_QUEUE_MODE: z.enum(["inline", "redis"]).optional().default("inline"),
  /** Required when AI_QUEUE_MODE=redis */
  REDIS_URL: z.string().optional(),
  AI_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).optional().default(4),
  /**
   * When AI_QUEUE_MODE=redis, also start the BullMQ worker inside the API process (single-process dev only).
   */
  AI_EMBEDDED_WORKER: z
    .string()
    .optional()
    .default("false")
    .transform((s) => s === "true" || s === "1"),

  /* ----------------------------- Phase B assets ---------------------------- */

  /** Where encrypted asset objects are stored. `zerog` requires the ZEROG_* vars. */
  STORAGE_PROVIDER: z.enum(["local", "zerog"]).optional().default("local"),
  /** Local adapter root (also used for the local integrity read-back). */
  ASSET_STORAGE_DIR: z.string().optional().default(".data/asset-objects"),
  /** Temporary chunk storage. Must be on a writable local volume. */
  ASSET_UPLOAD_TMP_DIR: z
    .string()
    .optional()
    .default(".data/upload-sessions"),
  /** Maximum declared plaintext upload size. */
  ASSET_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .default(200 * 1024 * 1024),
  /** Client chunk size used when the request does not pick one. */
  ASSET_CHUNK_SIZE: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .default(5 * 1024 * 1024),
  /** Maximum accepted chunk size (also the route body limit). */
  ASSET_MAX_CHUNK_SIZE: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .default(8 * 1024 * 1024),
  /** Upload sessions expire after this many seconds. */
  ASSET_UPLOAD_SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .default(60 * 60),
  /**
   * Key-encryption key: 64 hex chars or base64 that decodes to 32 bytes.
   * Server-side only. Required when an upload is completed.
   */
  ASSET_KEK: z.string().optional(),
  /** Logical KEK version persisted with each object. */
  ASSET_KEK_VERSION: z.coerce.number().int().positive().optional().default(1),

  /** 0G Storage (only read when STORAGE_PROVIDER=zerog). */
  ZEROG_INDEXER_RPC: z.string().url().optional(),
  ZEROG_RPC: z.string().url().optional(),
  ZEROG_PRIVATE_KEY: z.string().optional(),

  /* --------------------------- Phase E marketplace ------------------------- */

  /**
   * When true, accepting a buyer quote issues an access grant without a paid
   * purchase (development / tests only; keep false in production).
   */
  DATA_MARKETPLACE_DEV_GRANTS: z
    .string()
    .optional()
    .default("false")
    .transform((s) => s === "true" || s === "1"),

  /* --------------------------- Phase F payments --------------------------- */

  /**
   * Default `mock` issues intents without Stripe/Hedera. Use `stripe` with
   * STRIPE_* keys; `hedera` uses stub payloads unless Hedera env is complete.
   */
  PAYMENT_PROVIDER: z.enum(["mock", "stripe", "hedera"]).optional().default("mock"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  /** Platform fee in basis points (100 = 1%). */
  PLATFORM_FEE_BPS: z.coerce.number().int().min(0).max(10_000).optional().default(1000),
  /** Hours until access_grants issued after payment expire. */
  ACCESS_GRANT_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).optional().default(24),
  /**
   * When true with PAYMENT_PROVIDER=mock, POST .../mock-confirm marks a purchase paid.
   * Keep false in production.
   */
  PAYMENT_MOCK_CONFIRM: z
    .string()
    .optional()
    .default("false")
    .transform((s) => s === "true" || s === "1"),

  /** Block first payout until contributor acknowledges tax/KYC (test labels). */
  PAYOUT_REQUIRES_TAX_ACK: z
    .string()
    .optional()
    .default("true")
    .transform((s) => s === "true" || s === "1"),

  /** When true, requested payouts settle immediately (local testing only). */
  PAYOUT_MOCK_AUTO_SETTLE: z
    .string()
    .optional()
    .default("false")
    .transform((s) => s === "true" || s === "1"),

  /* --------------------------- Hedera payments (Phase F) ------------------ */

  HEDERA_NETWORK: z.enum(["testnet", "mainnet"]).optional().default("testnet"),
  HEDERA_MIRROR_URL: z.string().url().optional(),
  /** Platform account that receives buyer HBAR transfers. */
  HEDERA_TREASURY_ACCOUNT_ID: z.string().optional(),
  /** Optional operator account (HCS / future server-signed transfers). */
  HEDERA_ACCOUNT_ID: z.string().optional(),
  HEDERA_PRIVATE_KEY: z.string().optional(),
  /** Test FX: tinybars credited per USD cent on the price tag. */
  HEDERA_TINYBARS_PER_USD_CENT: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .default(100_000),
  HEDERA_MIN_TINYBARS: z.coerce.number().int().positive().optional().default(100_000),
  /**
   * Integration tests: accept `sim_hedera_*` transaction ids without mirror HTTP.
   */
  HEDERA_PAYMENT_SIMULATE_VERIFY: z
    .string()
    .optional()
    .default("false")
    .transform((s) => s === "true" || s === "1"),

  /** HCS topic for license/purchase hash anchoring (Phase G). */
  HEDERA_TOPIC_ID: z.string().optional(),
  /** Integration tests: record simulated HCS rows without submitting to testnet. */
  HEDERA_HCS_SIMULATE: z
    .string()
    .optional()
    .default("false")
    .transform((s) => s === "true" || s === "1"),
});

export type ApiEnv = z.infer<typeof envSchema>;

export function parseApiEnv(input: NodeJS.ProcessEnv): ApiEnv {
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    const msg = parsed.error.errors
      .map((e) => `${e.path.join(".")}: ${e.message}`)
      .join("; ");
    throw new Error(`Invalid environment: ${msg}`);
  }
  return parsed.data;
}
