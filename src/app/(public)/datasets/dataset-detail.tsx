"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { getBrowserApiBase } from "@/lib/api-base";

type DetailResponse = {
  dataset: {
    id: string;
    slug: string;
    title: string;
    description: string | null;
    assetType: string;
    priceCents: number;
    currency: string;
    publishedAt: string | null;
  };
  licenseTemplate: {
    id: string;
    name: string;
    version: string;
    summary: string | null;
    allowsAiTraining: boolean;
    allowsCommercialUse: boolean;
    attributionRequired: boolean;
  } | null;
  datasetLicense: {
    id: string;
    version: number;
    termsHash: string;
    effectiveAt: string;
  } | null;
  quality: {
    itemCount: number;
    averageScore: number | null;
    verdictCounts: Record<string, number>;
  };
};

type MeResponse = {
  memberships: Array<{ organizationId: string; name: string; role: string }>;
};

export function DatasetDetail({ slugOrId }: { slugOrId: string }) {
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<string>("");
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [quoteAccepted, setQuoteAccepted] = useState(false);
  const [needsPayment, setNeedsPayment] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(
        `${getBrowserApiBase()}/marketplace/datasets/${encodeURIComponent(slugOrId)}`,
        { credentials: "include" },
      );
      if (res.status === 404) {
        setLoadError("This dataset was not found or is not published.");
        setDetail(null);
        return;
      }
      if (!res.ok) {
        throw new Error(`Could not load dataset (${res.status})`);
      }
      setDetail((await res.json()) as DetailResponse);
    } catch (e) {
      setLoadError((e as Error).message);
      setDetail(null);
    }
  }, [slugOrId]);

  const loadMe = useCallback(async () => {
    try {
      const res = await fetch(`${getBrowserApiBase()}/me`, {
        credentials: "include",
      });
      if (!res.ok) {
        setMe(null);
        return;
      }
      const body = (await res.json()) as MeResponse;
      setMe(body);
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  useEffect(() => {
    if (me && me.memberships.length > 0 && selectedOrg === "") {
      setSelectedOrg(me.memberships[0]!.organizationId);
    }
  }, [me, selectedOrg]);

  async function requestQuote() {
    if (!selectedOrg || !detail) {
      return;
    }
    setQuoteBusy(true);
    setQuoteError(null);
    setQuoteAccepted(false);
    setNeedsPayment(false);
    try {
      const res = await fetch(
        `${getBrowserApiBase()}/organizations/${selectedOrg}/quotes`,
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ datasetId: detail.dataset.id, ttlMinutes: 60 }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        quote?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          body.error?.message ?? `Quote failed (${res.status})`,
        );
      }
      setQuoteId(body.quote?.id ?? null);
    } catch (e) {
      setQuoteError((e as Error).message);
    } finally {
      setQuoteBusy(false);
    }
  }

  async function acceptQuote() {
    if (!selectedOrg || !quoteId) {
      return;
    }
    setQuoteBusy(true);
    setQuoteError(null);
    try {
      const res = await fetch(
        `${getBrowserApiBase()}/organizations/${selectedOrg}/quotes/${quoteId}/accept`,
        {
          method: "POST",
          credentials: "include",
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        accessToken?: string;
        error?: { code?: string; message?: string };
      };
      if (res.status === 402 || body.error?.code === "payment_required") {
        setNeedsPayment(true);
        throw new Error(
          body.error?.message ??
            "Payment is required before this quote can be accepted.",
        );
      }
      if (!res.ok) {
        throw new Error(
          body.error?.message ?? `Accept failed (${res.status})`,
        );
      }
      if (body.accessToken) {
        setQuoteAccepted(true);
        setNeedsPayment(false);
      }
    } catch (e) {
      setQuoteError((e as Error).message);
    } finally {
      setQuoteBusy(false);
    }
  }

  if (loadError) {
    return (
      <p className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        {loadError}
      </p>
    );
  }

  if (!detail) {
    return <p className="text-muted-foreground">Loading…</p>;
  }

  const price = (detail.dataset.priceCents / 100).toLocaleString(undefined, {
    style: "currency",
    currency: detail.dataset.currency,
  });

  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {detail.dataset.assetType}
            </p>
            <h2 className="text-2xl font-semibold text-foreground">
              {detail.dataset.title}
            </h2>
            {detail.dataset.description ? (
              <p className="mt-2 max-w-2xl text-muted-foreground">
                {detail.dataset.description}
              </p>
            ) : null}
          </div>
          <p className="text-xl font-semibold text-foreground">{price}</p>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-foreground">Quality summary</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Aggregated from the latest AI analysis on approved items in this listing.
        </p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase text-muted-foreground">
              Approved items
            </dt>
            <dd className="text-lg font-medium text-foreground">
              {detail.quality.itemCount}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">
              Average score
            </dt>
            <dd className="text-lg font-medium text-foreground">
              {detail.quality.averageScore ?? "—"}
            </dd>
          </div>
        </dl>
        {Object.keys(detail.quality.verdictCounts).length > 0 ? (
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">
            {Object.entries(detail.quality.verdictCounts).map(([k, v]) => (
              <li
                key={k}
                className="rounded-full border border-border bg-background px-3 py-1 text-foreground"
              >
                {k}: {v}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-foreground">License</h3>
        {detail.licenseTemplate ? (
          <div className="mt-3 space-y-2 text-sm text-muted-foreground">
            <p className="text-foreground">
              <span className="font-medium">{detail.licenseTemplate.name}</span>{" "}
              (v{detail.licenseTemplate.version})
            </p>
            {detail.licenseTemplate.summary ? (
              <p>{detail.licenseTemplate.summary}</p>
            ) : null}
            <ul className="list-disc pl-5">
              <li>
                AI training:{" "}
                {detail.licenseTemplate.allowsAiTraining ? "allowed" : "not allowed"}
              </li>
              <li>
                Commercial use:{" "}
                {detail.licenseTemplate.allowsCommercialUse ? "allowed" : "not allowed"}
              </li>
              <li>
                Attribution:{" "}
                {detail.licenseTemplate.attributionRequired ? "required" : "optional"}
              </li>
            </ul>
            {detail.datasetLicense ? (
              <p className="text-xs text-muted-foreground">
                Listing terms version {detail.datasetLicense.version} · hash{" "}
                <code className="rounded bg-muted px-1 font-mono text-[11px]">
                  {detail.datasetLicense.termsHash.slice(0, 16)}…
                </code>
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            License template metadata is not available for this listing.
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-foreground">Buyer quote</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Request a price-bound quote for your organization. Accepting returns a
          short-lived access token for file retrieval when your environment allows
          it (paid purchase in production; optional dev mode for local testing).
        </p>

        {!me || me.memberships.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            <Link
              href={`/login?next=/datasets/${encodeURIComponent(slugOrId)}`}
              className="font-medium text-primary underline underline-offset-4"
            >
              Sign in
            </Link>{" "}
            and join an organization to request a quote.
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-2 sm:max-w-md">
              <label
                htmlFor="quote-org"
                className="text-sm font-medium text-foreground"
              >
                Organization
              </label>
              <select
                id="quote-org"
                value={selectedOrg}
                onChange={(e) => setSelectedOrg(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
              >
                {me.memberships.map((m) => (
                  <option key={m.organizationId} value={m.organizationId}>
                    {m.name} ({m.role})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => void requestQuote()}
                disabled={quoteBusy}
              >
                Request quote
              </Button>
              {quoteId ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void acceptQuote()}
                  disabled={quoteBusy}
                >
                  Accept quote
                </Button>
              ) : null}
            </div>
            {quoteId ? (
              <p className="text-xs text-muted-foreground">
                Active quote id:{" "}
                <code className="font-mono text-[11px]">{quoteId}</code>
              </p>
            ) : null}
            {quoteAccepted ? (
              <p className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-foreground">
                Access was issued for this quote (response included a grant
                token). In production, complete checkout first unless dev grants
                are enabled on the API.
              </p>
            ) : null}
            {needsPayment && detail ? (
              <p className="text-sm text-foreground">
                <Link
                  href={`/checkout/${encodeURIComponent(detail.dataset.id)}`}
                  className="font-medium text-primary underline underline-offset-4"
                >
                  Complete checkout
                </Link>{" "}
                for this dataset, then accept the quote again.
              </p>
            ) : null}
            {quoteError ? (
              <p className="text-sm text-destructive">{quoteError}</p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
