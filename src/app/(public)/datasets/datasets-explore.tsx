"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { getBrowserApiBase } from "@/lib/api-base";

type DatasetRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  assetType: string;
  priceCents: number;
  currency: string;
  publishedAt: string | null;
};

export function DatasetsExplore() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const q = searchParams.get("q") ?? "";
  const assetType = searchParams.get("assetType") ?? "";

  const [datasets, setDatasets] = useState<DatasetRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const runSearch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) {
        qs.set("q", q.trim());
      }
      if (assetType && assetType !== "all") {
        qs.set("assetType", assetType);
      }
      const res = await fetch(
        `${getBrowserApiBase()}/marketplace/datasets?${qs.toString()}`,
        { credentials: "include" },
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }
      const body = (await res.json()) as { datasets: DatasetRow[] };
      setDatasets(body.datasets);
    } catch (e) {
      setError((e as Error).message ?? "Could not load datasets");
      setDatasets([]);
    } finally {
      setLoading(false);
    }
  }, [q, assetType]);

  useEffect(() => {
    void runSearch();
  }, [runSearch]);

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    const qv = String(formData.get("q") ?? "").trim();
    const at = String(formData.get("assetType") ?? "");
    if (qv) {
      next.set("q", qv);
    }
    if (at && at !== "all") {
      next.set("assetType", at);
    }
    router.push(`/datasets?${next.toString()}`);
  }

  return (
    <div className="flex flex-col gap-8">
      <form
        onSubmit={submitFilters}
        className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm md:flex-row md:items-end"
      >
        <div className="flex flex-1 flex-col gap-2">
          <label htmlFor="ds-q" className="text-sm font-medium text-foreground">
            Search
          </label>
          <input
            id="ds-q"
            name="q"
            defaultValue={q}
            placeholder="Title or description"
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className="flex w-full flex-col gap-2 md:w-48">
          <label
            htmlFor="ds-type"
            className="text-sm font-medium text-foreground"
          >
            Asset type
          </label>
          <select
            id="ds-type"
            name="assetType"
            defaultValue={assetType || "all"}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">All</option>
            <option value="video">Video</option>
            <option value="image">Image</option>
            <option value="audio">Audio</option>
            <option value="document">Document</option>
            <option value="archive">Archive</option>
          </select>
        </div>
        <Button type="submit" className="w-full md:w-auto">
          Apply
        </Button>
      </form>

      {loading ? (
        <p className="text-muted-foreground">Loading datasets…</p>
      ) : null}
      {error ? (
        <p className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {!loading && !error && datasets && datasets.length === 0 ? (
        <p className="text-muted-foreground">
          No published datasets match your filters yet. Contributors can build
          drafts from approved uploads and publish when ready.
        </p>
      ) : null}

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(datasets ?? []).map((d) => (
          <li key={d.id}>
            <Link
              href={`/datasets/${d.slug}`}
              className="flex h-full flex-col gap-2 rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:border-ring hover:shadow-md"
            >
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {d.assetType}
              </span>
              <span className="text-lg font-semibold text-foreground">
                {d.title}
              </span>
              {d.description ? (
                <span className="line-clamp-2 text-sm text-muted-foreground">
                  {d.description}
                </span>
              ) : null}
              <span className="mt-auto pt-2 text-sm font-medium text-foreground">
                {(d.priceCents / 100).toLocaleString(undefined, {
                  style: "currency",
                  currency: d.currency,
                })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
