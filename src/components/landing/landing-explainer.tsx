"use client";

import { ScrollReveal } from "@/lib/ui/scroll-reveal";

export function LandingExplainer() {
  return (
    <section
      aria-labelledby="explainer-heading"
      className="border-b border-border/60 bg-muted/30 py-16 md:py-20"
      data-testid="landing-explainer"
    >
      <div className="mx-auto max-w-[1360px] px-5 md:px-12">
        <ScrollReveal>
          <h2
            id="explainer-heading"
            className="text-3xl font-bold tracking-tight text-foreground"
          >
            Quality & licensing
          </h2>
          <p className="mt-4 max-w-3xl text-muted-foreground">
            Every listing is reviewed for technical quality and rights clarity.
            Buyers receive license terms up front; contributors see how their
            clips are used and compensated.
          </p>
        </ScrollReveal>
        <dl className="mt-10 grid gap-6 md:grid-cols-3">
          {[
            {
              term: "Consent-forward",
              def: "Human verification and contributor agreements before clips go live.",
              testId: "explainer-consent",
            },
            {
              term: "Provenance",
              def: "Dataset cards show origin signals your compliance team expects.",
              testId: "explainer-provenance",
            },
            {
              term: "License clarity",
              def: "Usage scope, regions, and renewals are spelled out before checkout.",
              testId: "explainer-license",
            },
          ].map((row) => (
            <ScrollReveal
              key={row.testId}
              data-testid={row.testId}
              className="rounded-2xl border border-border bg-card p-6"
            >
              <dt className="text-sm font-semibold text-foreground">{row.term}</dt>
              <dd className="mt-2 text-sm text-muted-foreground">{row.def}</dd>
            </ScrollReveal>
          ))}
        </dl>
      </div>
    </section>
  );
}
