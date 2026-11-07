"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { getBrowserApiBase } from "@/lib/api-base";

type Summary = {
  availableCents: number;
  approvedCents: number;
  pendingCents: number;
  paidCents: number;
  inFlightPayoutCents: number;
  payoutTaxAcknowledged: boolean;
  currency: string;
};

type PayoutRow = {
  id: string;
  amountCents: number;
  currency: string;
  status: string;
  requestedAt: string;
};

export function EarningsClient() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`${getBrowserApiBase()}/contributor/earnings`, {
        credentials: "include",
      });
      const body = (await res.json().catch(() => ({}))) as {
        summary?: Summary;
        payouts?: PayoutRow[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message ?? `Failed (${res.status})`);
      }
      setSummary(body.summary ?? null);
      setPayouts(body.payouts ?? []);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function acknowledgeTax() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${getBrowserApiBase()}/contributor/payout-profile`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ taxAcknowledged: true }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(body.error?.message ?? `Failed (${res.status})`);
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function requestPayout() {
    if (!summary || summary.availableCents <= 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `po-${Date.now()}`;
      const res = await fetch(`${getBrowserApiBase()}/contributor/payouts`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amountCents: summary.availableCents,
          idempotencyKey,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string; code?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message ?? `Payout failed (${res.status})`);
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!summary) {
    return (
      <p className="text-muted-foreground">
        {error ?? "Loading earnings…"}
      </p>
    );
  }

  const fmt = (cents: number) =>
    (cents / 100).toLocaleString(undefined, {
      style: "currency",
      currency: summary.currency,
    });

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Available", fmt(summary.availableCents)],
          ["Approved", fmt(summary.approvedCents)],
          ["Pending", fmt(summary.pendingCents)],
          ["Paid out", fmt(summary.paidCents)],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <p className="text-xs font-medium uppercase text-muted-foreground">
              {label}
            </p>
            <p className="mt-1 text-xl font-semibold text-foreground">{value}</p>
          </div>
        ))}
      </div>

      {!summary.payoutTaxAcknowledged ? (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <p className="text-sm text-foreground">
            <span className="font-medium">Test only:</span> acknowledge tax/KYC
            labels before your first payout.
          </p>
          <Button
            type="button"
            className="mt-3"
            variant="secondary"
            disabled={busy}
            onClick={() => void acknowledgeTax()}
          >
            I understand (test acknowledgment)
          </Button>
        </div>
      ) : null}

      <Button
        type="button"
        disabled={
          busy ||
          summary.availableCents <= 0 ||
          !summary.payoutTaxAcknowledged
        }
        onClick={() => void requestPayout()}
      >
        Request payout ({fmt(summary.availableCents)})
      </Button>

      {payouts.length > 0 ? (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {payouts.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between px-4 py-3 text-sm"
            >
              <span className="capitalize text-muted-foreground">{p.status}</span>
              <span className="font-medium text-foreground">
                {fmt(p.amountCents)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
