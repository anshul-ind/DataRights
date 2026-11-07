import { Suspense } from "react";

import { PageShell } from "@/lib/ui/page-shell";

import { VerifyClient } from "./verify-client";

export default function VerifyPage() {
  return (
    <PageShell
      title="Verify with World ID"
      description="One verification per contributor account unlocks uploads. Proofs are checked on the server and the session cookie is refreshed when you succeed."
    >
      <Suspense
        fallback={<p className="text-muted-foreground">Loading…</p>}
      >
        <VerifyClient />
      </Suspense>
    </PageShell>
  );
}
