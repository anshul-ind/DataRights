import { relations } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* -------------------------------------------------------------------------- */
/* Enums                                                                      */
/* -------------------------------------------------------------------------- */

export const platformRoleEnum = pgEnum("platform_role", [
  "user",
  "platform_admin",
]);

export const orgRoleEnum = pgEnum("org_role", [
  "owner",
  "admin",
  "member",
  "viewer",
]);

export const invitationStatusEnum = pgEnum("invitation_status", [
  "pending",
  "accepted",
  "revoked",
  "expired",
]);

export const campaignStatusEnum = pgEnum("campaign_status", [
  "draft",
  "active",
  "paused",
  "completed",
  "archived",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "draft",
  "active",
  "paused",
  "closed",
]);

export const assetTypeEnum = pgEnum("asset_type", [
  "video",
  "image",
  "audio",
  "document",
  "archive",
]);

export const assetStatusEnum = pgEnum("asset_status", [
  "pending_upload",
  "uploaded",
  "scanning",
  "ready",
  "quarantined",
  "rejected",
]);

export const storageProviderEnum = pgEnum("storage_provider", [
  "local",
  "s3",
  "zerog",
]);

export const submissionStatusEnum = pgEnum("submission_status", [
  "draft",
  "submitted",
  "analyzing",
  "needs_review",
  "approved",
  "rejected",
  "withdrawn",
]);

export const analysisStatusEnum = pgEnum("analysis_status", [
  "queued",
  "running",
  "completed",
  "failed",
]);

export const analysisVerdictEnum = pgEnum("analysis_verdict", [
  "pass",
  "warn",
  "fail",
]);

export const reviewDecisionEnum = pgEnum("review_decision", [
  "pending",
  "approved",
  "rejected",
  "changes_requested",
]);

export const consentTypeEnum = pgEnum("consent_type", [
  "terms_of_service",
  "privacy_policy",
  "data_license",
  "world_id",
  "marketing",
]);

export const datasetStatusEnum = pgEnum("dataset_status", [
  "draft",
  "in_review",
  "published",
  "archived",
]);

export const licenseStatusEnum = pgEnum("license_status", [
  "draft",
  "active",
  "retired",
]);

export const purchaseStatusEnum = pgEnum("purchase_status", [
  "pending",
  "paid",
  "failed",
  "refunded",
  "cancelled",
]);

export const paymentProviderEnum = pgEnum("payment_provider", [
  "stripe",
  "hedera",
]);

export const paymentIntentStatusEnum = pgEnum("payment_intent_status", [
  "requires_payment",
  "processing",
  "succeeded",
  "failed",
  "refunded",
  "cancelled",
]);

export const webhookStatusEnum = pgEnum("webhook_status", [
  "received",
  "processed",
  "ignored",
  "failed",
]);

export const ledgerEntryTypeEnum = pgEnum("ledger_entry_type", [
  "buyer_charge",
  "platform_fee",
  "contributor_reward",
  "payout",
  "refund",
  "adjustment",
]);

export const rewardStatusEnum = pgEnum("reward_status", [
  "pending",
  "approved",
  "paid",
  "void",
]);

export const payoutStatusEnum = pgEnum("payout_status", [
  "requested",
  "approved",
  "processing",
  "paid",
  "rejected",
]);

export const blockchainNetworkEnum = pgEnum("blockchain_network", [
  "hedera_testnet",
  "hedera_mainnet",
]);

export const blockchainEventTypeEnum = pgEnum("blockchain_event_type", [
  "license_purchase",
  "dataset_provenance",
  "payout",
]);

export const blockchainEventStatusEnum = pgEnum("blockchain_event_status", [
  "pending",
  "confirmed",
  "failed",
  "not_configured",
]);

export const agentKeyStatusEnum = pgEnum("agent_key_status", [
  "active",
  "revoked",
  "expired",
]);

export const agentQuoteStatusEnum = pgEnum("agent_quote_status", [
  "open",
  "accepted",
  "expired",
  "cancelled",
]);

export const accessGrantStatusEnum = pgEnum("access_grant_status", [
  "active",
  "expired",
  "revoked",
]);

/* -------------------------------------------------------------------------- */
/* Identity, sessions, organizations (Phase 0 / Sprint 1 — preserved)          */
/* -------------------------------------------------------------------------- */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    platformRole: platformRoleEnum("platform_role").notNull().default("user"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("users_email_unique").on(t.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    refreshTokenHash: text("refresh_token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_refresh_token_hash_idx").on(t.refreshTokenHash),
  ],
);

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("organizations_slug_unique").on(t.slug)],
);

export const organizationProfiles = pgTable("organization_profiles", {
  organizationId: uuid("organization_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  billingEmail: text("billing_email"),
  settings: text("settings").notNull().default("{}"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const contributorProfiles = pgTable("contributor_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name"),
  /** Test / compliance gate before first payout (labeled in UI). */
  payoutTaxAcknowledgedAt: timestamp("payout_tax_acknowledged_at", {
    withTimezone: true,
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: orgRoleEnum("role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("org_memberships_org_user_unique").on(
      t.organizationId,
      t.userId,
    ),
    index("org_memberships_user_id_idx").on(t.userId),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: orgRoleEnum("role").notNull().default("member"),
    tokenHash: text("token_hash").notNull(),
    invitedByUserId: uuid("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: invitationStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("invitations_token_hash_unique").on(t.tokenHash),
    index("invitations_org_email_idx").on(t.organizationId, t.email),
  ],
);

/* -------------------------------------------------------------------------- */
/* Contributor verification and consent                                       */
/* -------------------------------------------------------------------------- */

/**
 * Pseudonymous World ID record. Stores the nullifier hash (not personal data),
 * never a phone number, iris code, or raw proof.
 */
export const worldIdVerifications = pgTable(
  "world_id_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    appId: text("app_id").notNull(),
    nullifierHash: text("nullifier_hash").notNull(),
    credentialType: text("credential_type").notNull().default("orb"),
    verificationLevel: text("verification_level").notNull().default("orb"),
    verifiedAt: timestamp("verified_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("world_id_app_nullifier_unique").on(t.appId, t.nullifierHash),
    index("world_id_user_id_idx").on(t.userId),
  ],
);

export const consents = pgTable(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    campaignTaskId: uuid("campaign_task_id").references(
      () => campaignTasks.id,
      { onDelete: "set null" },
    ),
    consentType: consentTypeEnum("consent_type").notNull(),
    documentVersion: text("document_version").notNull(),
    /** Hash of IP/user-agent only; raw values are not stored. */
    subjectHash: text("subject_hash"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("consents_user_id_idx").on(t.userId),
    index("consents_type_idx").on(t.consentType),
  ],
);

/* -------------------------------------------------------------------------- */
/* Supply: campaigns and tasks                                                */
/* -------------------------------------------------------------------------- */

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    status: campaignStatusEnum("status").notNull().default("draft"),
    assetType: assetTypeEnum("asset_type").notNull().default("video"),
    rewardPerApprovedAssetCents: integer("reward_per_approved_asset_cents")
      .notNull()
      .default(0),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("campaigns_slug_unique").on(t.slug),
    index("campaigns_status_idx").on(t.status),
    index("campaigns_created_by_idx").on(t.createdByUserId),
  ],
);

export const campaignTasks = pgTable(
  "campaign_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    instructions: text("instructions"),
    activityCategory: text("activity_category"),
    assetType: assetTypeEnum("asset_type").notNull().default("video"),
    requiredDurationSeconds: integer("required_duration_seconds"),
    maxFileSizeBytes: bigint("max_file_size_bytes", { mode: "number" }),
    rewardCents: integer("reward_cents").notNull().default(0),
    status: taskStatusEnum("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("campaign_tasks_campaign_id_idx").on(t.campaignId),
    index("campaign_tasks_status_idx").on(t.status),
  ],
);

/* -------------------------------------------------------------------------- */
/* Generic assets and encrypted storage objects                               */
/* -------------------------------------------------------------------------- */

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contributorUserId: uuid("contributor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assetType: assetTypeEnum("asset_type").notNull(),
    mimeType: text("mime_type").notNull(),
    originalFilename: text("original_filename"),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    status: assetStatusEnum("status").notNull().default("pending_upload"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("assets_contributor_idx").on(t.contributorUserId),
    index("assets_status_idx").on(t.status),
    index("assets_checksum_idx").on(t.checksumSha256),
  ],
);

/**
 * Envelope encryption: a per-file DEK is wrapped by a server-side KEK.
 * Only wrapped key material and GCM nonce/tag are persisted — never the KEK.
 */
export const assetObjects = pgTable(
  "asset_objects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    provider: storageProviderEnum("provider").notNull().default("local"),
    objectKey: text("object_key").notNull(),
    /** 0G storage root hash / S3 ETag equivalent. Null until stored. */
    rootHash: text("root_hash"),
    encryptionAlgorithm: text("encryption_algorithm")
      .notNull()
      .default("aes-256-gcm"),
    keyVersion: integer("key_version").notNull().default(1),
    wrappedDek: text("wrapped_dek").notNull(),
    dekWrapIv: text("dek_wrap_iv").notNull(),
    dekWrapAuthTag: text("dek_wrap_auth_tag").notNull(),
    fileIv: text("file_iv").notNull(),
    fileAuthTag: text("file_auth_tag").notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("asset_objects_asset_id_idx").on(t.assetId),
    uniqueIndex("asset_objects_provider_key_unique").on(
      t.provider,
      t.objectKey,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Submissions, AI analysis, human review                                     */
/* -------------------------------------------------------------------------- */

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contributorUserId: uuid("contributor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    campaignTaskId: uuid("campaign_task_id").references(
      () => campaignTasks.id,
      { onDelete: "set null" },
    ),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => assets.id, { onDelete: "restrict" }),
    consentId: uuid("consent_id").references(() => consents.id, {
      onDelete: "set null",
    }),
    status: submissionStatusEnum("status").notNull().default("draft"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("submissions_asset_unique").on(t.assetId),
    index("submissions_contributor_idx").on(t.contributorUserId),
    index("submissions_task_idx").on(t.campaignTaskId),
    index("submissions_status_idx").on(t.status),
  ],
);

export const aiAnalyses = pgTable(
  "ai_analyses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    status: analysisStatusEnum("status").notNull().default("queued"),
    verdict: analysisVerdictEnum("verdict"),
    score: integer("score"),
    report: jsonb("report").$type<Record<string, unknown>>(),
    providerMeta: jsonb("provider_meta").$type<Record<string, unknown>>(),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ai_analyses_submission_idx").on(t.submissionId),
    index("ai_analyses_status_idx").on(t.status),
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    reviewerUserId: uuid("reviewer_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    decision: reviewDecisionEnum("decision").notNull().default("pending"),
    notes: text("notes"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("reviews_submission_idx").on(t.submissionId),
    index("reviews_reviewer_idx").on(t.reviewerUserId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Licensing and marketplace                                                  */
/* -------------------------------------------------------------------------- */

export const licenseTemplates = pgTable(
  "license_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    version: text("version").notNull().default("1.0"),
    summary: text("summary"),
    terms: text("terms"),
    allowsAiTraining: boolean("allows_ai_training").notNull().default(false),
    allowsRedistribution: boolean("allows_redistribution")
      .notNull()
      .default(false),
    allowsCommercialUse: boolean("allows_commercial_use")
      .notNull()
      .default(false),
    attributionRequired: boolean("attribution_required")
      .notNull()
      .default(true),
    status: licenseStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("license_templates_key_unique").on(t.key)],
);

export const datasets = pgTable(
  "datasets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    status: datasetStatusEnum("status").notNull().default("draft"),
    assetType: assetTypeEnum("asset_type").notNull().default("video"),
    licenseTemplateId: uuid("license_template_id").references(
      () => licenseTemplates.id,
      { onDelete: "restrict" },
    ),
    priceCents: integer("price_cents").notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("datasets_slug_unique").on(t.slug),
    index("datasets_status_idx").on(t.status),
    index("datasets_asset_type_idx").on(t.assetType),
  ],
);

export const datasetItems = pgTable(
  "dataset_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    datasetId: uuid("dataset_id")
      .notNull()
      .references(() => datasets.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "restrict" }),
    addedAt: timestamp("added_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("dataset_items_dataset_submission_unique").on(
      t.datasetId,
      t.submissionId,
    ),
    index("dataset_items_dataset_idx").on(t.datasetId),
  ],
);

/** Immutable, versioned license terms attached to a purchase. */
export const datasetLicenses = pgTable(
  "dataset_licenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    datasetId: uuid("dataset_id")
      .notNull()
      .references(() => datasets.id, { onDelete: "restrict" }),
    licenseTemplateId: uuid("license_template_id")
      .notNull()
      .references(() => licenseTemplates.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    termsHash: text("terms_hash").notNull(),
    termsSnapshot: jsonb("terms_snapshot")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    effectiveAt: timestamp("effective_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("dataset_licenses_dataset_version_unique").on(
      t.datasetId,
      t.version,
    ),
    index("dataset_licenses_dataset_idx").on(t.datasetId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Commerce, payments, ledger, rewards, payouts                               */
/* -------------------------------------------------------------------------- */

export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    datasetId: uuid("dataset_id")
      .notNull()
      .references(() => datasets.id, { onDelete: "restrict" }),
    datasetLicenseId: uuid("dataset_license_id")
      .notNull()
      .references(() => datasetLicenses.id, { onDelete: "restrict" }),
    purchasedByUserId: uuid("purchased_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: purchaseStatusEnum("status").notNull().default("pending"),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [
    index("purchases_org_idx").on(t.organizationId),
    index("purchases_dataset_idx").on(t.datasetId),
    index("purchases_status_idx").on(t.status),
  ],
);

export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    provider: paymentProviderEnum("provider").notNull(),
    providerRef: text("provider_ref"),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    status: paymentIntentStatusEnum("status")
      .notNull()
      .default("requires_payment"),
    /** Client-generated key; unique constraint makes retries idempotent. */
    idempotencyKey: text("idempotency_key").notNull(),
    providerMetadata: jsonb("provider_metadata").$type<
      Record<string, unknown>
    >(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("payment_intents_idempotency_unique").on(t.idempotencyKey),
    uniqueIndex("payment_intents_provider_ref_unique").on(
      t.provider,
      t.providerRef,
    ),
    index("payment_intents_purchase_idx").on(t.purchaseId),
    index("payment_intents_status_idx").on(t.status),
  ],
);

export const paymentWebhookEvents = pgTable(
  "payment_webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: paymentProviderEnum("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    eventType: text("event_type").notNull(),
    payloadHash: text("payload_hash").notNull(),
    status: webhookStatusEnum("status").notNull().default("received"),
    errorMessage: text("error_message"),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("payment_webhook_events_provider_event_unique").on(
      t.provider,
      t.providerEventId,
    ),
    index("payment_webhook_events_status_idx").on(t.status),
  ],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    purchaseId: uuid("purchase_id").references(() => purchases.id, {
      onDelete: "set null",
    }),
    contributorUserId: uuid("contributor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    entryType: ledgerEntryTypeEnum("entry_type").notNull(),
    /** Signed minor units: positive credit, negative debit. */
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    reference: text("reference"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ledger_entries_org_idx").on(t.organizationId),
    index("ledger_entries_purchase_idx").on(t.purchaseId),
    index("ledger_entries_contributor_idx").on(t.contributorUserId),
    index("ledger_entries_created_at_idx").on(t.createdAt),
  ],
);

export const contributorRewards = pgTable(
  "contributor_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contributorUserId: uuid("contributor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "restrict" }),
    purchaseId: uuid("purchase_id").references(() => purchases.id, {
      onDelete: "set null",
    }),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    status: rewardStatusEnum("status").notNull().default("pending"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("contributor_rewards_contributor_idx").on(t.contributorUserId),
    index("contributor_rewards_status_idx").on(t.status),
    uniqueIndex("contributor_rewards_purchase_submission_unique").on(
      t.purchaseId,
      t.submissionId,
    ),
  ],
);

export const payouts = pgTable(
  "payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contributorUserId: uuid("contributor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    status: payoutStatusEnum("status").notNull().default("requested"),
    provider: text("provider"),
    providerRef: text("provider_ref"),
    idempotencyKey: text("idempotency_key"),
    requestedAt: timestamp("requested_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("payouts_contributor_idx").on(t.contributorUserId),
    index("payouts_status_idx").on(t.status),
    uniqueIndex("payouts_contributor_idempotency_unique").on(
      t.contributorUserId,
      t.idempotencyKey,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Blockchain audit trail (hashes and IDs only — never personal data)         */
/* -------------------------------------------------------------------------- */

export const blockchainEvents = pgTable(
  "blockchain_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    network: blockchainNetworkEnum("network").notNull(),
    eventType: blockchainEventTypeEnum("event_type").notNull(),
    topicId: text("topic_id"),
    transactionId: text("transaction_id"),
    sequenceNumber: bigint("sequence_number", { mode: "number" }),
    /** Hash of the canonical payload; the payload itself stays off-chain. */
    payloadHash: text("payload_hash").notNull(),
    status: blockchainEventStatusEnum("status")
      .notNull()
      .default("pending"),
    errorMessage: text("error_message"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("blockchain_events_network_idx").on(t.network),
    index("blockchain_events_transaction_idx").on(t.transactionId),
    index("blockchain_events_status_idx").on(t.status),
    index("blockchain_events_type_idx").on(t.eventType),
  ],
);

/* -------------------------------------------------------------------------- */
/* Buyer AI agents and short-lived access grants                              */
/* -------------------------------------------------------------------------- */

export const agentApiKeys = pgTable(
  "agent_api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    spendCapCents: integer("spend_cap_cents").notNull().default(0),
    spentCents: integer("spent_cents").notNull().default(0),
    status: agentKeyStatusEnum("status").notNull().default("active"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("agent_api_keys_hash_unique").on(t.keyHash),
    index("agent_api_keys_org_idx").on(t.organizationId),
    index("agent_api_keys_status_idx").on(t.status),
  ],
);

export const agentQuotes = pgTable(
  "agent_quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Set when the quote is created via an org agent key (Phase H); null for interactive buyer quotes. */
    agentApiKeyId: uuid("agent_api_key_id").references(() => agentApiKeys.id, {
      onDelete: "cascade",
    }),
    datasetId: uuid("dataset_id")
      .notNull()
      .references(() => datasets.id, { onDelete: "restrict" }),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    status: agentQuoteStatusEnum("status").notNull().default("open"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("agent_quotes_org_idx").on(t.organizationId),
    index("agent_quotes_key_idx").on(t.agentApiKeyId),
    index("agent_quotes_dataset_idx").on(t.datasetId),
    index("agent_quotes_status_idx").on(t.status),
  ],
);

export const accessGrants = pgTable(
  "access_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    datasetId: uuid("dataset_id")
      .notNull()
      .references(() => datasets.id, { onDelete: "restrict" }),
    purchaseId: uuid("purchase_id").references(() => purchases.id, {
      onDelete: "set null",
    }),
    agentQuoteId: uuid("agent_quote_id").references(() => agentQuotes.id, {
      onDelete: "set null",
    }),
    issuedToUserId: uuid("issued_to_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    issuedToAgentKeyId: uuid("issued_to_agent_key_id").references(
      () => agentApiKeys.id,
      { onDelete: "set null" },
    ),
    /** Opaque token is only ever stored hashed. */
    tokenHash: text("token_hash").notNull(),
    /** Server-side key reference for decryption; never the key itself. */
    encryptionKeyRef: text("encryption_key_ref"),
    status: accessGrantStatusEnum("status").notNull().default("active"),
    maxDownloads: integer("max_downloads").notNull().default(100),
    downloadCount: integer("download_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("access_grants_token_hash_unique").on(t.tokenHash),
    index("access_grants_org_idx").on(t.organizationId),
    index("access_grants_dataset_idx").on(t.datasetId),
    index("access_grants_status_idx").on(t.status),
    index("access_grants_expires_idx").on(t.expiresAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Ops: audit log and notifications                                           */
/* -------------------------------------------------------------------------- */

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorAgentKeyId: uuid("actor_agent_key_id").references(
      () => agentApiKeys.id,
      { onDelete: "set null" },
    ),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    /** Hash only; raw IP addresses are not retained. */
    ipHash: text("ip_hash"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("audit_logs_org_idx").on(t.organizationId),
    index("audit_logs_actor_idx").on(t.actorUserId),
    index("audit_logs_action_idx").on(t.action),
    index("audit_logs_created_at_idx").on(t.createdAt),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId),
    index("notifications_read_idx").on(t.readAt),
  ],
);

/* -------------------------------------------------------------------------- */
/* Relations                                                                  */
/* -------------------------------------------------------------------------- */

export const usersRelations = relations(users, ({ many, one }) => ({
  sessions: many(sessions),
  memberships: many(organizationMemberships),
  contributorProfile: one(contributorProfiles, {
    fields: [users.id],
    references: [contributorProfiles.userId],
  }),
  worldIdVerifications: many(worldIdVerifications),
  consents: many(consents),
  assets: many(assets),
  submissions: many(submissions),
  reviews: many(reviews),
  contributorRewards: many(contributorRewards),
  payouts: many(payouts),
  notifications: many(notifications),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const organizationsRelations = relations(
  organizations,
  ({ many, one }) => ({
    memberships: many(organizationMemberships),
    invitations: many(invitations),
    profile: one(organizationProfiles, {
      fields: [organizations.id],
      references: [organizationProfiles.organizationId],
    }),
    purchases: many(purchases),
    agentApiKeys: many(agentApiKeys),
    agentQuotes: many(agentQuotes),
    accessGrants: many(accessGrants),
    ledgerEntries: many(ledgerEntries),
    auditLogs: many(auditLogs),
  }),
);

export const organizationMembershipsRelations = relations(
  organizationMemberships,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [organizationMemberships.organizationId],
      references: [organizations.id],
    }),
    user: one(users, {
      fields: [organizationMemberships.userId],
      references: [users.id],
    }),
  }),
);

export const invitationsRelations = relations(invitations, ({ one }) => ({
  organization: one(organizations, {
    fields: [invitations.organizationId],
    references: [organizations.id],
  }),
  invitedBy: one(users, {
    fields: [invitations.invitedByUserId],
    references: [users.id],
  }),
}));

export const worldIdVerificationsRelations = relations(
  worldIdVerifications,
  ({ one }) => ({
    user: one(users, {
      fields: [worldIdVerifications.userId],
      references: [users.id],
    }),
  }),
);

export const consentsRelations = relations(consents, ({ one }) => ({
  user: one(users, { fields: [consents.userId], references: [users.id] }),
  campaignTask: one(campaignTasks, {
    fields: [consents.campaignTaskId],
    references: [campaignTasks.id],
  }),
}));

export const campaignsRelations = relations(campaigns, ({ many, one }) => ({
  tasks: many(campaignTasks),
  createdBy: one(users, {
    fields: [campaigns.createdByUserId],
    references: [users.id],
  }),
}));

export const campaignTasksRelations = relations(
  campaignTasks,
  ({ many, one }) => ({
    campaign: one(campaigns, {
      fields: [campaignTasks.campaignId],
      references: [campaigns.id],
    }),
    submissions: many(submissions),
  }),
);

export const assetsRelations = relations(assets, ({ many, one }) => ({
  contributor: one(users, {
    fields: [assets.contributorUserId],
    references: [users.id],
  }),
  objects: many(assetObjects),
  submission: one(submissions, {
    fields: [assets.id],
    references: [submissions.assetId],
  }),
}));

export const assetObjectsRelations = relations(assetObjects, ({ one }) => ({
  asset: one(assets, {
    fields: [assetObjects.assetId],
    references: [assets.id],
  }),
}));

export const submissionsRelations = relations(
  submissions,
  ({ many, one }) => ({
    contributor: one(users, {
      fields: [submissions.contributorUserId],
      references: [users.id],
    }),
    task: one(campaignTasks, {
      fields: [submissions.campaignTaskId],
      references: [campaignTasks.id],
    }),
    asset: one(assets, {
      fields: [submissions.assetId],
      references: [assets.id],
    }),
    analyses: many(aiAnalyses),
    reviews: many(reviews),
    datasetItems: many(datasetItems),
    rewards: many(contributorRewards),
  }),
);

export const aiAnalysesRelations = relations(aiAnalyses, ({ one }) => ({
  submission: one(submissions, {
    fields: [aiAnalyses.submissionId],
    references: [submissions.id],
  }),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  submission: one(submissions, {
    fields: [reviews.submissionId],
    references: [submissions.id],
  }),
  reviewer: one(users, {
    fields: [reviews.reviewerUserId],
    references: [users.id],
  }),
}));

export const licenseTemplatesRelations = relations(
  licenseTemplates,
  ({ many }) => ({
    datasets: many(datasets),
    datasetLicenses: many(datasetLicenses),
  }),
);

export const datasetsRelations = relations(datasets, ({ many, one }) => ({
  items: many(datasetItems),
  licenses: many(datasetLicenses),
  purchases: many(purchases),
  accessGrants: many(accessGrants),
  defaultLicenseTemplate: one(licenseTemplates, {
    fields: [datasets.licenseTemplateId],
    references: [licenseTemplates.id],
  }),
  createdBy: one(users, {
    fields: [datasets.createdByUserId],
    references: [users.id],
  }),
}));

export const datasetItemsRelations = relations(datasetItems, ({ one }) => ({
  dataset: one(datasets, {
    fields: [datasetItems.datasetId],
    references: [datasets.id],
  }),
  submission: one(submissions, {
    fields: [datasetItems.submissionId],
    references: [submissions.id],
  }),
}));

export const datasetLicensesRelations = relations(
  datasetLicenses,
  ({ one, many }) => ({
    dataset: one(datasets, {
      fields: [datasetLicenses.datasetId],
      references: [datasets.id],
    }),
    template: one(licenseTemplates, {
      fields: [datasetLicenses.licenseTemplateId],
      references: [licenseTemplates.id],
    }),
    purchases: many(purchases),
  }),
);

export const purchasesRelations = relations(purchases, ({ many, one }) => ({
  organization: one(organizations, {
    fields: [purchases.organizationId],
    references: [organizations.id],
  }),
  dataset: one(datasets, {
    fields: [purchases.datasetId],
    references: [datasets.id],
  }),
  datasetLicense: one(datasetLicenses, {
    fields: [purchases.datasetLicenseId],
    references: [datasetLicenses.id],
  }),
  purchasedBy: one(users, {
    fields: [purchases.purchasedByUserId],
    references: [users.id],
  }),
  paymentIntents: many(paymentIntents),
  ledgerEntries: many(ledgerEntries),
  rewards: many(contributorRewards),
  accessGrants: many(accessGrants),
}));

export const paymentIntentsRelations = relations(
  paymentIntents,
  ({ one }) => ({
    purchase: one(purchases, {
      fields: [paymentIntents.purchaseId],
      references: [purchases.id],
    }),
  }),
);

export const ledgerEntriesRelations = relations(ledgerEntries, ({ one }) => ({
  organization: one(organizations, {
    fields: [ledgerEntries.organizationId],
    references: [organizations.id],
  }),
  purchase: one(purchases, {
    fields: [ledgerEntries.purchaseId],
    references: [purchases.id],
  }),
  contributor: one(users, {
    fields: [ledgerEntries.contributorUserId],
    references: [users.id],
  }),
}));

export const contributorRewardsRelations = relations(
  contributorRewards,
  ({ one }) => ({
    contributor: one(users, {
      fields: [contributorRewards.contributorUserId],
      references: [users.id],
    }),
    submission: one(submissions, {
      fields: [contributorRewards.submissionId],
      references: [submissions.id],
    }),
    purchase: one(purchases, {
      fields: [contributorRewards.purchaseId],
      references: [purchases.id],
    }),
  }),
);

export const payoutsRelations = relations(payouts, ({ one }) => ({
  contributor: one(users, {
    fields: [payouts.contributorUserId],
    references: [users.id],
  }),
}));

export const agentApiKeysRelations = relations(
  agentApiKeys,
  ({ many, one }) => ({
    organization: one(organizations, {
      fields: [agentApiKeys.organizationId],
      references: [organizations.id],
    }),
    createdBy: one(users, {
      fields: [agentApiKeys.createdByUserId],
      references: [users.id],
    }),
    quotes: many(agentQuotes),
    grants: many(accessGrants),
  }),
);

export const agentQuotesRelations = relations(agentQuotes, ({ many, one }) => ({
  organization: one(organizations, {
    fields: [agentQuotes.organizationId],
    references: [organizations.id],
  }),
  agentApiKey: one(agentApiKeys, {
    fields: [agentQuotes.agentApiKeyId],
    references: [agentApiKeys.id],
  }),
  dataset: one(datasets, {
    fields: [agentQuotes.datasetId],
    references: [datasets.id],
  }),
  grants: many(accessGrants),
}));

export const accessGrantsRelations = relations(
  accessGrants,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [accessGrants.organizationId],
      references: [organizations.id],
    }),
    dataset: one(datasets, {
      fields: [accessGrants.datasetId],
      references: [datasets.id],
    }),
    purchase: one(purchases, {
      fields: [accessGrants.purchaseId],
      references: [purchases.id],
    }),
    agentQuote: one(agentQuotes, {
      fields: [accessGrants.agentQuoteId],
      references: [agentQuotes.id],
    }),
    issuedToUser: one(users, {
      fields: [accessGrants.issuedToUserId],
      references: [users.id],
    }),
    issuedToAgentKey: one(agentApiKeys, {
      fields: [accessGrants.issuedToAgentKeyId],
      references: [agentApiKeys.id],
    }),
  }),
);

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  organization: one(organizations, {
    fields: [auditLogs.organizationId],
    references: [organizations.id],
  }),
  actorUser: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
  actorAgentKey: one(agentApiKeys, {
    fields: [auditLogs.actorAgentKeyId],
    references: [agentApiKeys.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));
