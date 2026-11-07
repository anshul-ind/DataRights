import { createHash } from "node:crypto";

import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
  type InferSelectModel,
} from "drizzle-orm";

import {
  aiAnalyses,
  datasetItems,
  datasetLicenses,
  datasets,
  licenseTemplates,
  reviews,
  submissions,
  type Database,
} from "@datarights/database";

type LicenseTemplateRow = InferSelectModel<typeof licenseTemplates>;

export type TermsSnapshot = {
  templateId: string;
  templateKey: string;
  templateVersion: string;
  name: string;
  allowsAiTraining: boolean;
  allowsRedistribution: boolean;
  allowsCommercialUse: boolean;
  attributionRequired: boolean;
  summary: string | null;
  terms: string | null;
};

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

export function hashTermsSnapshot(snapshot: TermsSnapshot): string {
  return createHash("sha256").update(stableStringify(snapshot)).digest("hex");
}

export function termsSnapshotFromTemplate(
  template: LicenseTemplateRow,
): TermsSnapshot {
  return {
    templateId: template.id,
    templateKey: template.key,
    templateVersion: template.version,
    name: template.name,
    allowsAiTraining: template.allowsAiTraining,
    allowsRedistribution: template.allowsRedistribution,
    allowsCommercialUse: template.allowsCommercialUse,
    attributionRequired: template.attributionRequired,
    summary: template.summary,
    terms: template.terms,
  };
}

/**
 * Returns the current dataset_license row for purchases and quotes, bumping
 * the version whenever license template text or flags change.
 */
export async function ensureDatasetLicenseSnapshot(options: {
  db: Database;
  datasetId: string;
  licenseTemplate: LicenseTemplateRow;
}): Promise<InferSelectModel<typeof datasetLicenses>> {
  const { db, datasetId, licenseTemplate } = options;
  const snapshot = termsSnapshotFromTemplate(licenseTemplate);
  const termsHash = hashTermsSnapshot(snapshot);

  const [latest] = await db
    .select()
    .from(datasetLicenses)
    .where(eq(datasetLicenses.datasetId, datasetId))
    .orderBy(desc(datasetLicenses.version))
    .limit(1);

  if (latest && latest.termsHash === termsHash) {
    return latest;
  }

  const nextVersion = (latest?.version ?? 0) + 1;

  const [inserted] = await db
    .insert(datasetLicenses)
    .values({
      datasetId,
      licenseTemplateId: licenseTemplate.id,
      version: nextVersion,
      termsHash,
      termsSnapshot: snapshot as unknown as Record<string, unknown>,
    })
    .returning();

  if (!inserted) {
    throw new Error("Failed to create dataset license version");
  }

  return inserted;
}

function slugifyTitle(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "dataset";
}

export async function ensureUniqueDatasetSlug(
  db: Database,
  baseSlug: string,
): Promise<string> {
  let slug = baseSlug;
  let n = 1;
  while (
    await db.query.datasets.findFirst({ where: eq(datasets.slug, slug) })
  ) {
    slug = `${baseSlug}-${n}`;
    n += 1;
  }
  return slug;
}

export async function resolveDefaultLicenseTemplate(db: Database) {
  const row = await db.query.licenseTemplates.findFirst({
    where: eq(licenseTemplates.status, "active"),
    orderBy: (t, { asc }) => [asc(t.key)],
  });
  return row ?? null;
}

export async function resolveLicenseTemplateForDataset(
  db: Database,
  dataset: { licenseTemplateId: string | null },
) {
  if (dataset.licenseTemplateId) {
    return db.query.licenseTemplates.findFirst({
      where: eq(licenseTemplates.id, dataset.licenseTemplateId),
    });
  }
  return resolveDefaultLicenseTemplate(db);
}

export async function getDatasetIdForAsset(
  db: Database,
  assetId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ datasetId: datasetItems.datasetId })
    .from(datasetItems)
    .innerJoin(submissions, eq(datasetItems.submissionId, submissions.id))
    .where(eq(submissions.assetId, assetId))
    .limit(1);
  return row?.datasetId ?? null;
}

export async function listPublishedDatasets(options: {
  db: Database;
  q?: string;
  assetType?: "video" | "image" | "audio" | "document" | "archive";
  sort?: "newest" | "price_asc";
  limit: number;
  offset: number;
}) {
  const { db, q, assetType, sort, limit, offset } = options;

  const conditions = [eq(datasets.status, "published")];

  if (assetType) {
    conditions.push(eq(datasets.assetType, assetType));
  }
  if (q && q.trim()) {
    const pattern = `%${q.trim()}%`;
    conditions.push(
      or(
        ilike(datasets.title, pattern),
        ilike(datasets.slug, pattern),
        ilike(datasets.description, pattern),
      )!,
    );
  }

  const orderBy =
    sort === "price_asc"
      ? [datasets.priceCents, desc(datasets.publishedAt)]
      : [desc(datasets.publishedAt)];

  const rows = await db
    .select({
      id: datasets.id,
      slug: datasets.slug,
      title: datasets.title,
      description: datasets.description,
      assetType: datasets.assetType,
      priceCents: datasets.priceCents,
      currency: datasets.currency,
      publishedAt: datasets.publishedAt,
      licenseTemplateId: datasets.licenseTemplateId,
      createdAt: datasets.createdAt,
    })
    .from(datasets)
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(limit)
    .offset(offset);

  return rows;
}

export async function getPublishedDatasetBySlugOrId(
  db: Database,
  slugOrId: string,
) {
  const row = await db.query.datasets.findFirst({
    where: and(
      eq(datasets.status, "published"),
      or(eq(datasets.slug, slugOrId), eq(datasets.id, slugOrId)),
    ),
  });
  return row ?? null;
}

/** Quality summary for public dataset detail: aggregates latest AI analysis on approved items. */
export async function getDatasetQualitySummary(
  db: Database,
  datasetId: string,
): Promise<{
  itemCount: number;
  averageScore: number | null;
  verdictCounts: Record<string, number>;
}> {
  const items = await db
    .select({ submissionId: datasetItems.submissionId })
    .from(datasetItems)
    .where(eq(datasetItems.datasetId, datasetId));

  if (items.length === 0) {
    return { itemCount: 0, averageScore: null, verdictCounts: {} };
  }

  const submissionIds = items.map((i) => i.submissionId);

  const approvedSubs = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        inArray(submissions.id, submissionIds),
        eq(submissions.status, "approved"),
      ),
    );

  const approvedIds = new Set(approvedSubs.map((s) => s.id));
  if (approvedIds.size === 0) {
    return { itemCount: 0, averageScore: null, verdictCounts: {} };
  }

  const analyses = await db
    .select({
      submissionId: aiAnalyses.submissionId,
      score: aiAnalyses.score,
      verdict: aiAnalyses.verdict,
      createdAt: aiAnalyses.createdAt,
    })
    .from(aiAnalyses)
    .where(inArray(aiAnalyses.submissionId, [...approvedIds]))
    .orderBy(desc(aiAnalyses.createdAt));

  const latestBySubmission = new Map<
    string,
    { score: number | null; verdict: string | null }
  >();
  for (const a of analyses) {
    if (!latestBySubmission.has(a.submissionId)) {
      latestBySubmission.set(a.submissionId, {
        score: a.score,
        verdict: a.verdict,
      });
    }
  }

  let scoreSum = 0;
  let scoreN = 0;
  const verdictCounts: Record<string, number> = {};

  for (const v of latestBySubmission.values()) {
    if (v.score !== null && v.score !== undefined) {
      scoreSum += v.score;
      scoreN += 1;
    }
    const key = v.verdict ?? "unknown";
    verdictCounts[key] = (verdictCounts[key] ?? 0) + 1;
  }

  return {
    itemCount: approvedIds.size,
    averageScore: scoreN > 0 ? Math.round(scoreSum / scoreN) : null,
    verdictCounts,
  };
}

export async function getLatestDatasetLicense(
  db: Database,
  datasetId: string,
) {
  const [row] = await db
    .select()
    .from(datasetLicenses)
    .where(eq(datasetLicenses.datasetId, datasetId))
    .orderBy(desc(datasetLicenses.version))
    .limit(1);
  return row ?? null;
}

export async function assertContributorOwnsDataset(
  db: Database,
  datasetId: string,
  userId: string,
) {
  const row = await db.query.datasets.findFirst({
    where: and(eq(datasets.id, datasetId), eq(datasets.createdByUserId, userId)),
  });
  return row ?? null;
}

export async function createContributorDataset(options: {
  db: Database;
  contributorUserId: string;
  title: string;
  description?: string | null;
  assetType?: "video" | "image" | "audio" | "document" | "archive";
  licenseTemplateId?: string | null;
}) {
  const {
    db,
    contributorUserId,
    title,
    description,
    assetType = "video",
    licenseTemplateId,
  } = options;

  let templateId = licenseTemplateId ?? null;
  if (!templateId) {
    const t = await resolveDefaultLicenseTemplate(db);
    templateId = t?.id ?? null;
  }

  const baseSlug = slugifyTitle(title);
  const slug = await ensureUniqueDatasetSlug(db, baseSlug);

  const [row] = await db
    .insert(datasets)
    .values({
      slug,
      title: title.trim(),
      description: description?.trim() ?? null,
      status: "draft",
      assetType,
      licenseTemplateId: templateId,
      createdByUserId: contributorUserId,
    })
    .returning();

  if (!row) {
    throw new Error("Failed to create dataset");
  }

  return row;
}

export async function addApprovedSubmissionsToDataset(options: {
  db: Database;
  contributorUserId: string;
  datasetId: string;
  submissionIds: string[];
}) {
  const { db, contributorUserId, datasetId, submissionIds } = options;

  const ds = await assertContributorOwnsDataset(db, datasetId, contributorUserId);
  if (!ds) {
    return { error: "forbidden" as const };
  }
  if (ds.status === "published" || ds.status === "archived") {
    return { error: "immutable" as const };
  }

  const added: string[] = [];
  for (const submissionId of submissionIds) {
    const sub = await db.query.submissions.findFirst({
      where: and(
        eq(submissions.id, submissionId),
        eq(submissions.contributorUserId, contributorUserId),
      ),
    });
    if (!sub) {
      continue;
    }
    if (sub.status !== "approved") {
      continue;
    }
    const approvedReview = await db.query.reviews.findFirst({
      where: and(
        eq(reviews.submissionId, submissionId),
        eq(reviews.decision, "approved"),
      ),
    });
    if (!approvedReview) {
      continue;
    }

    await db
      .insert(datasetItems)
      .values({ datasetId, submissionId })
      .onConflictDoNothing({
        target: [datasetItems.datasetId, datasetItems.submissionId],
      });
    added.push(submissionId);
  }

  return { added };
}

export async function publishContributorDataset(options: {
  db: Database;
  contributorUserId: string;
  datasetId: string;
  licenseTemplateId?: string | null;
}) {
  const { db, contributorUserId, datasetId, licenseTemplateId } = options;

  const ds = await assertContributorOwnsDataset(db, datasetId, contributorUserId);
  if (!ds) {
    return { error: "forbidden" as const };
  }
  if (ds.status === "published") {
    return { error: "already_published" as const };
  }

  const itemCount = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(datasetItems)
    .where(eq(datasetItems.datasetId, datasetId));

  if ((itemCount[0]?.n ?? 0) < 1) {
    return { error: "no_items" as const };
  }

  const templateId = licenseTemplateId ?? ds.licenseTemplateId;
  if (!templateId) {
    return { error: "no_license_template" as const };
  }

  const template = await db.query.licenseTemplates.findFirst({
    where: eq(licenseTemplates.id, templateId),
  });
  if (!template || template.status !== "active") {
    return { error: "invalid_license_template" as const };
  }

  await ensureDatasetLicenseSnapshot({
    db,
    datasetId,
    licenseTemplate: template,
  });

  const [updated] = await db
    .update(datasets)
    .set({
      status: "published",
      publishedAt: new Date(),
      licenseTemplateId: templateId,
      updatedAt: new Date(),
    })
    .where(eq(datasets.id, datasetId))
    .returning();

  if (!updated) {
    return { error: "update_failed" as const };
  }

  return { dataset: updated };
}
