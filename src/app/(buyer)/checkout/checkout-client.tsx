"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getBrowserApiBase } from "@/lib/api-base";

type MeResponse = {
  memberships: Array<{ organizationId: string; name: string; role: string }>;
};

type DetailResponse = {
  dataset: {
    id: string;
    title: string;
    priceCents: number;
    currency: string;
  };
};

export function CheckoutClient({ datasetId }: { datasetId: string }) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [selectedOrg, setSelectedOrg] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [devMode, setDevMode] = useState(false);
  const [paymentIntentId, setPaymentIntentId] = useState<string | null>(null);
  const [hederaPay, setHederaPay] = useState<{
    treasuryAccountId: string;
    amountTinybars: number;
    memo: string;
    network: string;
  } | null>(null);
  const [hederaTxId, setHederaTxId] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const [meRes, dsRes] = await Promise.all([
        fetch(`${getBrowserApiBase()}/me`, { credentials: "include" }),
        fetch(
          `${getBrowserApiBase()}/marketplace/datasets/${encodeURIComponent(datasetId)}`,
          { credentials: "include" },
        ),
      ]);
      if (meRes.ok) {
        setMe((await meRes.json()) as MeResponse);
      } else {
        setMe(null);
      }
      if (dsRes.ok) {
        setDetail((await dsRes.json()) as DetailResponse);
      } else {
        setDetail(null);
        setError("Dataset not found or not published.");
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [datasetId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (me && me.memberships.length > 0 && selectedOrg === "") {
      setSelectedOrg(me.memberships[0]!.organizationId);
    }
  }, [me, selectedOrg]);

  async function startCheckout() {
    if (!selectedOrg || !detail) {
      return;
    }
    setBusy(true);
    setError(null);
    setPaid(false);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `ck-${Date.now()}`;
      const res = await fetch(
        `${getBrowserApiBase()}/organizations/${selectedOrg}/checkout`,
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            datasetId: detail.dataset.id,
            idempotencyKey,
          }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        paymentIntent?: { id: string; clientSecret: string | null };
        devMode?: boolean;
        provider?: string;
        hedera?: {
          treasuryAccountId: string;
          amountTinybars: number;
          memo: string;
          network: string;
        };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message ?? `Checkout failed (${res.status})`);
      }
      setPaymentIntentId(body.paymentIntent?.id ?? null);
      setClientSecret(body.paymentIntent?.clientSecret ?? null);
      setDevMode(Boolean(body.devMode));
      setHederaPay(body.hedera ?? null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmHederaPayment() {
    if (!paymentIntentId || !hederaTxId.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${getBrowserApiBase()}/payments/hedera/confirm`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          paymentIntentId,
          transactionId: hederaTxId.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          body.error?.message ?? `Hedera confirm failed (${res.status})`,
        );
      }
      setPaid(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmMockPayment() {
    if (!paymentIntentId) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${getBrowserApiBase()}/payments/mock/confirm`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paymentIntentId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          body.error?.message ?? `Mock confirm failed (${res.status})`,
        );
      }
      setPaid(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me) {
    return (
      <p className="text-sm text-muted-foreground">
        <Link
          href={`/login?next=/checkout/${encodeURIComponent(datasetId)}`}
          className="font-medium text-primary underline underline-offset-4"
        >
          Sign in
        </Link>{" "}
        with an organization to check out.
      </p>
    );
  }

  if (!detail) {
    return (
      <p className="text-muted-foreground">
        {error ?? "Loading dataset…"}
      </p>
    );
  }

  const price = (detail.dataset.priceCents / 100).toLocaleString(undefined, {
    style: "currency",
    currency: detail.dataset.currency,
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-foreground">
          {detail.dataset.title}
        </h2>
        <p className="mt-1 text-2xl font-semibold text-foreground">{price}</p>
        <div className="mt-4 flex flex-col gap-2 sm:max-w-md">
          <label
            htmlFor="checkout-org"
            className="text-sm font-medium text-foreground"
          >
            Organization
          </label>
          <select
            id="checkout-org"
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
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => void startCheckout()}
            disabled={busy || paid}
          >
            Start checkout
          </Button>
          {paymentIntentId && (devMode || clientSecret === "mock_client_secret") ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void confirmMockPayment()}
              disabled={busy || paid}
            >
              Confirm payment (dev)
            </Button>
          ) : null}
        </div>
        {hederaPay && !devMode ? (
          <div className="mt-4 space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-sm">
            <p className="font-medium text-foreground">Hedera {hederaPay.network} transfer</p>
            <p className="text-muted-foreground">
              Send <strong>{hederaPay.amountTinybars.toLocaleString()}</strong>{" "}
              tinybars to{" "}
              <code className="font-mono text-xs">{hederaPay.treasuryAccountId}</code>{" "}
              with memo{" "}
              <code className="font-mono text-xs">{hederaPay.memo}</code>.
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium">Transaction ID</span>
              <Input
                value={hederaTxId}
                onChange={(e) => setHederaTxId(e.target.value)}
                placeholder="0.0.12345@1234567890.123456789"
                disabled={busy || paid}
              />
            </label>
            <Button
              type="button"
              variant="secondary"
              disabled={busy || paid || !hederaTxId.trim()}
              onClick={() => void confirmHederaPayment()}
            >
              Verify transfer on mirror
            </Button>
          </div>
        ) : null}
        {clientSecret && !devMode && !hederaPay ? (
          <p className="mt-4 text-xs text-muted-foreground">
            Stripe client secret issued — complete payment in Stripe (test mode).
          </p>
        ) : null}
        {devMode && paymentIntentId ? (
          <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
            DEV MODE: use mock confirm when the API has{" "}
            <code className="font-mono">PAYMENT_PROVIDER=mock</code> and{" "}
            <code className="font-mono">PAYMENT_MOCK_CONFIRM=true</code>.
          </p>
        ) : null}
        {paid ? (
          <p className="mt-4 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">
            Payment recorded. Return to the dataset and accept your quote to
            download.
          </p>
        ) : null}
        {error ? (
          <p className="mt-4 text-sm text-destructive">{error}</p>
        ) : null}
      </div>
      <Link
        href="/purchased"
        className="text-sm font-medium text-primary underline underline-offset-4"
      >
        View purchase history
      </Link>
    </div>
  );
}
