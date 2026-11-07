"use client";

import { useCallback, useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getBrowserApiBase } from "@/lib/api-base";

type QueueItem = {
  submission: { id: string; status: string; submittedAt: string | null };
  contributorEmail: string | null;
  asset: {
    id: string;
    assetType: string;
    mimeType: string;
    status: string;
    sizeBytes: string;
    checksumSha256: string;
  } | null;
  latestAnalysis: {
    id: string;
    status: string;
    verdict: string | null;
    score: number | null;
    completedAt: string | null;
    provider: string;
    model: string;
  } | null;
};

type ReviewDetail = {
  submission: QueueItem["submission"] & { assetId: string };
  analyses: Array<{
    id: string;
    status: string;
    verdict: string | null;
    score: number | null;
    report: Record<string, unknown> | null;
    errorMessage: string | null;
  }>;
};

export function AdminReviewClient() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [decision, setDecision] = useState<
    "approved" | "rejected" | "changes_requested"
  >("approved");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadQueue = useCallback(async () => {
    setError(null);
    const res = await fetch(`${getBrowserApiBase()}/admin/review-queue`, {
      credentials: "include",
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(
        body?.error?.message ?? `Could not load queue (${res.status}).`,
      );
      setItems([]);
      return;
    }
    const json = (await res.json()) as { items: QueueItem[] };
    setItems(json.items);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadQueue().finally(() => {
      if (!cancelled) {
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadQueue]);

  const loadDetail = useCallback(async (submissionId: string) => {
    setError(null);
    const res = await fetch(
      `${getBrowserApiBase()}/admin/submissions/${submissionId}`,
      { credentials: "include" },
    );
    if (!res.ok) {
      setError("Could not load submission detail.");
      setDetail(null);
      return;
    }
    const json = (await res.json()) as ReviewDetail;
    setDetail(json);
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  async function submitReview() {
    if (!selectedId) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        `${getBrowserApiBase()}/admin/submissions/${selectedId}/review`,
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            decision,
            notes: notes.trim() || undefined,
          }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(body?.error?.message ?? `Save failed (${res.status})`);
      }
      setNotes("");
      await loadQueue();
      setSelectedId(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const report = detail?.analyses[0]?.report as
    | { providerMode?: string; summary?: string }
    | null
    | undefined;

  return (
    <div className="flex flex-col gap-6">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Queue</CardTitle>
          <CardDescription>
            Submissions waiting for review or still analyzing. Rows with MOCK
            in the report use the offline AI provider.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {loading ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <p className="text-muted-foreground">Nothing in the queue.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {items.map((row) => (
                <li key={row.submission.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(row.submission.id)}
                    className={
                      selectedId === row.submission.id
                        ? "w-full rounded-lg border border-ring bg-muted/40 px-3 py-2 text-left"
                        : "w-full rounded-lg border border-border px-3 py-2 text-left transition hover:bg-muted/40"
                    }
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{row.submission.id}</span>
                      <span className="text-xs text-muted-foreground">
                        {row.submission.status}
                      </span>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {row.contributorEmail ?? "—"} ·{" "}
                      {row.asset?.assetType ?? "asset"} ·{" "}
                      {row.latestAnalysis?.verdict ?? "pending verdict"}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadQueue()}
          >
            Refresh
          </Button>
        </CardContent>
      </Card>

      {selectedId ? (
        <Card>
          <CardHeader>
            <CardTitle>Review</CardTitle>
            <CardDescription>
              Decision is recorded in `reviews` and updates submission + asset
              status.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {detail ? (
              <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm">
                <p>
                  <span className="text-muted-foreground">Analysis status:</span>{" "}
                  {detail.analyses[0]?.status ?? "—"}
                </p>
                {report?.providerMode ? (
                  <p>
                    <span className="text-muted-foreground">AI mode:</span>{" "}
                    <strong>{report.providerMode}</strong>{" "}
                    {report.providerMode === "MOCK"
                      ? "(offline stub — not a live model)"
                      : "(live provider — costs may apply)"}
                  </p>
                ) : null}
                {report?.summary ? (
                  <p className="mt-2 text-pretty">{report.summary}</p>
                ) : null}
                {detail.analyses[0]?.errorMessage ? (
                  <p className="mt-2 text-destructive">
                    {detail.analyses[0].errorMessage}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-muted-foreground">Loading detail…</p>
            )}

            <div className="flex flex-col gap-2">
              <Label htmlFor="decision">Decision</Label>
              <Select
                value={decision}
                onValueChange={(v) => {
                  setDecision(v as "approved" | "rejected" | "changes_requested");
                }}
              >
                <SelectTrigger id="decision" size="sm" className="w-full max-w-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="approved">Approve</SelectItem>
                    <SelectItem value="rejected">Reject</SelectItem>
                    <SelectItem value="changes_requested">
                      Request changes
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="notes">Notes (optional)</Label>
              <textarea
                id="notes"
                rows={3}
                className="min-h-[5rem] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <Button
              type="button"
              onClick={() => void submitReview()}
              disabled={saving || !detail}
            >
              {saving ? "Saving…" : "Submit decision"}
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
