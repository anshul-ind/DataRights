"use client";

import Link from "next/link";
import { useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export function LandingRoleTabs() {
  const [role, setRole] = useState<"contributor" | "buyer">("contributor");

  return (
    <section
      aria-labelledby="roles-heading"
      className="border-b border-border/60 bg-muted/30 py-16 md:py-20"
      data-testid="landing-role-tabs"
    >
      <div className="mx-auto max-w-[1360px] px-5 md:px-12">
        <h2
          id="roles-heading"
          className="text-3xl font-bold tracking-tight text-foreground"
        >
          Built for contributors and buyers
        </h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Same marketplace, tailored workflows — upload and earn, or browse and
          license.
        </p>

        <Tabs
          value={role}
          onValueChange={(v) => setRole(v as "contributor" | "buyer")}
          className="mt-8"
        >
          <TabsList variant="line" className="w-full max-w-md justify-start">
            <TabsTrigger value="contributor" data-testid="role-tab-contributor">
              Contributor
            </TabsTrigger>
            <TabsTrigger value="buyer" data-testid="role-tab-buyer">
              Buyer
            </TabsTrigger>
          </TabsList>
          <TabsContent keepMounted value="contributor" className="mt-6">
            <div
              className="rounded-2xl border border-border bg-card p-6 shadow-sm md:p-8"
              data-testid="role-panel-contributor"
            >
              <ul className="list-inside list-disc space-y-2 text-sm text-muted-foreground">
                <li>Verify once, upload on your schedule</li>
                <li>Track contributions and earnings in one place</li>
                <li>Transparent licensing — you keep rights to your work</li>
              </ul>
              <Link
                href="/verify"
                className={cn(
                  buttonVariants({ variant: "default", size: "lg" }),
                  "mt-6 inline-flex min-h-11 rounded-full px-6",
                )}
                data-testid="landing-role-cta-contributor"
              >
                Start contributing
              </Link>
            </div>
          </TabsContent>
          <TabsContent keepMounted value="buyer" className="mt-6">
            <div
              className="rounded-2xl border border-border bg-card p-6 shadow-sm md:p-8"
              data-testid="role-panel-buyer"
            >
              <ul className="list-inside list-disc space-y-2 text-sm text-muted-foreground">
                <li>Browse datasets with clear usage terms</li>
                <li>License access for your team or product</li>
                <li>Provenance signals for compliance reviews</li>
              </ul>
              <Link
                href="/datasets"
                className={cn(
                  buttonVariants({ variant: "default", size: "lg" }),
                  "mt-6 inline-flex min-h-11 rounded-full px-6",
                )}
                data-testid="landing-role-cta-buyer"
              >
                Explore datasets
              </Link>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </section>
  );
}
