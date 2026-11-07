import { Suspense } from "react";

import { PageShell } from "@/lib/ui/page-shell";

import { DatasetsExplore } from "./datasets-explore";

export default function DatasetsExplorePage() {
  return (
    <PageShell
      title="Explore datasets"
      description="Browse published listings backed by the database. Filter by asset type or search by title."
    >
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <DatasetsExplore />
      </Suspense>
    </PageShell>
  );
}
