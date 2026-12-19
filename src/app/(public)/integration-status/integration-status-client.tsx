"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getBrowserApiBase } from "@/lib/api-base";

type Payload = {
  knownLimitations: Record<string, string>;
  payments: { provider: string };
};

export function IntegrationStatusClient() {
  const [data, setData] = useState<Payload | null>(null);

  useEffect(() => {
    void fetch(`${getBrowserApiBase()}/public/integration-status`)
      .then((r) => r.json())
      .then((j) => setData(j as Payload))
      .catch(() => setData(null));
  }, []);

  return (
    <main className="mx-auto max-w-2xl px-4 py-12" data-testid="integration-status-root">
      <h1 className="text-3xl font-semibold">Integration status</h1>
      <p className="mt-2 text-muted-foreground">
        Sprint 7 gaps remain open until dedicated UI/E2E work lands.
      </p>
      {data ? (
        <Card className="mt-8">
          <CardHeader>
            <CardTitle>Carry-forward</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {Object.entries(data.knownLimitations).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <span>{k}</span>
                <Badge variant="secondary">{v}</Badge>
              </div>
            ))}
            <p className="pt-4">
              Payments: <Badge variant="outline">{data.payments.provider}</Badge>
            </p>
          </CardContent>
        </Card>
      ) : (
        <p className="mt-8 text-muted-foreground">Loading…</p>
      )}
    </main>
  );
}
