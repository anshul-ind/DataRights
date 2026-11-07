import { PageShell } from "@/lib/ui/page-shell";
import { getServerApiBaseUrl } from "@/lib/server-api-base";

import { DatasetDetail } from "../dataset-detail";

type DatasetDetailsPageProps = {
  params: Promise<{ id: string }>;
};

export default async function DatasetDetailsPage({
  params,
}: DatasetDetailsPageProps) {
  const { id } = await params;

  const base = getServerApiBaseUrl();
  let title = "Dataset";
  let description: string | undefined;
  try {
    const res = await fetch(
      `${base}/v1/marketplace/datasets/${encodeURIComponent(id)}`,
      { next: { revalidate: 60 } },
    );
    if (res.ok) {
      const body = (await res.json()) as {
        dataset?: { title?: string; description?: string | null };
      };
      if (body.dataset?.title) {
        title = body.dataset.title;
      }
      if (body.dataset?.description) {
        description = body.dataset.description;
      }
    }
  } catch {
    // SSR hint only; client still loads via /api/v1
  }

  return (
    <PageShell
      title={title}
      description={
        description ??
        "Quality summary, license version, and org-scoped quote flow."
      }
    >
      <DatasetDetail slugOrId={id} />
    </PageShell>
  );
}
