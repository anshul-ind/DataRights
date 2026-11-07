"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getBrowserApiBase } from "@/lib/api-base";

type Mode = "login" | "register";

function safeNextPath(value: string | null): string {
  if (!value) {
    return "/contributor";
  }
  // Only allow same-origin absolute paths; reject protocol-relative URLs.
  if (!value.startsWith("/") || value.startsWith("//")) {
    return "/contributor";
  }
  return value;
}

function errorMessage(status: number, body: unknown): string {
  if (typeof body === "object" && body !== null && "error" in body) {
    const err = (body as { error?: { message?: string; code?: string } }).error;
    if (typeof err?.message === "string") {
      return err.message;
    }
  }
  if (status === 409) {
    return "That email is already registered. Try logging in instead.";
  }
  if (status === 401) {
    return "Invalid email or password.";
  }
  if (status === 429) {
    return "Too many attempts. Wait a minute and try again.";
  }
  if (status === 503) {
    return "The API cannot reach the database. Start Postgres (see README) and ensure DATABASE_URL is correct.";
  }
  return "Something went wrong. Please try again.";
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = useMemo(
    () => safeNextPath(searchParams.get("next")),
    [searchParams],
  );
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // A guard redirect carries ?next=. Try the refresh cookie so an expired
  // access token does not force a full re-login.
  useEffect(() => {
    if (!searchParams.get("next")) {
      return;
    }

    let cancelled = false;
    setRestoring(true);

    fetch(`${getBrowserApiBase()}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    })
      .then((res) => {
        if (res.ok && !cancelled) {
          router.replace(nextPath);
          router.refresh();
        }
      })
      .catch(() => {
        // No refresh cookie or API unreachable: show the form.
      })
      .finally(() => {
        if (!cancelled) {
          setRestoring(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [nextPath, router, searchParams]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const res = await fetch(`${getBrowserApiBase()}/auth/${mode}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          // Non-JSON error body.
        }
        setError(errorMessage(res.status, body));
        return;
      }

      router.replace(nextPath);
      router.refresh();
    } catch {
      setError(
        "Could not reach the API. Check that the backend is running (and that `/api/v1` proxy or NEXT_PUBLIC_API_URL is set).",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">
          {mode === "login" ? "Log in to DataRights" : "Create your account"}
        </CardTitle>
        <CardDescription>
          {mode === "login"
            ? "Contributors and buyer organizations use the same sign-in."
            : "Start contributing data or create a buyer organization."}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <Button
            type="button"
            variant={mode === "login" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={mode === "login"}
            onClick={() => {
              setMode("login");
              setError(null);
            }}
          >
            Log in
          </Button>
          <Button
            type="button"
            variant={mode === "register" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={mode === "register"}
            onClick={() => {
              setMode("register");
              setError(null);
            }}
          >
            Create account
          </Button>
        </div>

        {restoring ? (
          <p className="text-sm text-muted-foreground" role="status">
            Restoring your session…
          </p>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>
              {mode === "register"
                ? "Could not create account"
                : "Could not sign in"}
            </AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <form className="flex flex-col gap-3" onSubmit={submit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              minLength={8}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {mode === "register" ? (
              <p className="text-xs text-muted-foreground">
                At least 8 characters.
              </p>
            ) : null}
          </div>

          <Button type="submit" disabled={pending} className="mt-1" data-testid="auth-submit">
            {pending
              ? "Please wait…"
              : mode === "login"
                ? "Log in"
                : "Create account"}
          </Button>
        </form>

        <p className="text-center text-sm text-muted-foreground">
          <Link href="/" className="underline underline-offset-4">
            Back to DataRights
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
