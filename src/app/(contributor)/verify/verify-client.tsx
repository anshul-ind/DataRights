"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  IDKitWidget,
  VerificationLevel,
  type ISuccessResult,
} from "@worldcoin/idkit";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { getBrowserApiBase } from "@/lib/api-base";
import { cn } from "@/lib/utils";

const APP_ID = process.env.NEXT_PUBLIC_WORLD_ID_APP_ID;
const ACTION =
  process.env.NEXT_PUBLIC_WORLD_ID_ACTION ?? "datarights-contributor-v1";

function safeNextPath(value: string | null): string {
  if (!value) {
    return "/contributor";
  }
  if (!value.startsWith("/") || value.startsWith("//")) {
    return "/contributor";
  }
  return value;
}

export function VerifyClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = useMemo(
    () => safeNextPath(searchParams.get("next")),
    [searchParams],
  );

  const [error, setError] = useState<string | null>(null);

  if (!APP_ID) {
    return (
      <Alert variant="destructive">
        <AlertTitle>World ID is not configured</AlertTitle>
        <AlertDescription>
          Set <code className="text-xs">NEXT_PUBLIC_WORLD_ID_APP_ID</code> (and
          optionally <code className="text-xs">NEXT_PUBLIC_WORLD_ID_ACTION</code>)
          in your environment, then restart the dev server.
        </AlertDescription>
      </Alert>
    );
  }

  const handleVerify = async (result: ISuccessResult) => {
    setError(null);
    const res = await fetch(`${getBrowserApiBase()}/world-id/verify`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nullifier_hash: result.nullifier_hash,
        merkle_root: result.merkle_root,
        proof: result.proof,
        verification_level: result.verification_level,
        action: ACTION,
      }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string; code?: string };
      } | null;
      const message =
        body?.error?.message ??
        body?.error?.code ??
        `Verification failed (${res.status})`;
      throw new Error(message);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not verify</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <IDKitWidget
        app_id={APP_ID}
        action={ACTION}
        verification_level={VerificationLevel.Device}
        onSuccess={() => {
          router.replace(nextPath);
        }}
        handleVerify={handleVerify}
        onError={(code: unknown) => {
          setError(`World ID error: ${String(code)}`);
        }}
      />

      <div className="flex flex-wrap gap-2">
        <Link
          href="/contributor"
          className={cn(buttonVariants({ variant: "secondary" }))}
        >
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}
