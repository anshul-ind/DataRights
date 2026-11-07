import { Suspense } from "react";

import { PageShell } from "@/lib/ui/page-shell";

import { AdminReviewClient } from "./review-client";

export default function AdminReviewPage() {
  return (
    <PageShell
      title="Admin — Review"
      description="AI-labeled submissions (MOCK or REAL) and human decisions. Uses the same session cookies as the rest of the app."
    >
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <AdminReviewClient />
      </Suspense>
    </PageShell>
  );
}
