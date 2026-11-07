"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { getBrowserApiBase } from "@/lib/api-base";

type MeResponse = {
  memberships: Array<{ organizationId: string; name: string; role: string }>;
};

type PurchaseRow = {
  id: string;
  datasetId: string;
  status: string;
  priceCents: number;
  currency: string;
  createdAt: string;
  paidAt: string | null;
};

export function PurchasedClient() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [selectedOrg, setSelectedOrg] = useState("");
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    try {
      const res = await fetch(`${getBrowserApiBase()}/me`, {
        credentials: "include",
      });
      if (!res.ok) {
        setMe(null);
        return;
      }
      setMe((await res.json()) as MeResponse);
    } catch {
      setMe(null);
    }
  }, []);

  const loadPurchases = useCallback(async (orgId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `${getBrowserApiBase()}/organizations/${orgId}/purchases`,
        { credentials: "include" },
      );
      const body = (await res.json().catch(() => ({}))) as {
        purchases?: PurchaseRow[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          body.error?.message ?? `Could not load purchases (${res.status})`,
        );
      }
      setPurchases(body.purchases ?? []);
    } catch (e) {
      setError((e as Error).message);
      setPurchases([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  useEffect(() => {
    if (me && me.memberships.length > 0 && selectedOrg === "") {
      setSelectedOrg(me.memberships[0]!.organizationId);
    }
  }, [me, selectedOrg]);

  useEffect(() => {
    if (selectedOrg) {
      void loadPurchases(selectedOrg);
    }
  }, [selectedOrg, loadPurchases]);

  if (!me) {
    return (
      <p className="text-sm text-muted-foreground">
        <Link
          href="/login?next=/purchased"
          className="font-medium text-primary underline underline-offset-4"
        >
          Sign in
        </Link>{" "}
        to see organization purchases.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 sm:max-w-md">
        <label
          htmlFor="purchased-org"
          className="text-sm font-medium text-foreground"
        >
          Organization
        </label>
        <select
          id="purchased-org"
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
      {loading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : purchases.length === 0 ? (
        <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          No purchases yet. Browse{" "}
          <Link href="/datasets" className="text-primary underline">
            datasets
          </Link>{" "}
          to buy a license.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {purchases.map((p) => (
            <li key={p.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">
                  Dataset {p.datasetId.slice(0, 8)}…
                </p>
                <p className="text-xs text-muted-foreground">
                  {new Date(p.createdAt).toLocaleString()} ·{" "}
                  <span className="capitalize">{p.status}</span>
                </p>
              </div>
              <p className="text-sm font-semibold text-foreground">
                {(p.priceCents / 100).toLocaleString(undefined, {
                  style: "currency",
                  currency: p.currency,
                })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
