"use client";

import { ScrollReveal } from "@/lib/ui/scroll-reveal";

const steps = [
  {
    title: "Verify",
    body: "Prove you’re a unique human and link your contributor profile securely.",
    testId: "how-step-1",
  },
  {
    title: "Upload",
    body: "Submit clips with metadata; we check quality and consent before listing.",
    testId: "how-step-2",
  },
  {
    title: "Earn & license",
    body: "Contributors get paid; buyers license dataset access with clear terms.",
    testId: "how-step-3",
  },
];

export function LandingHowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-heading"
      className="border-b border-border/60 bg-background py-16 md:py-20"
      data-testid="landing-how-it-works"
    >
      <div className="mx-auto max-w-[1360px] px-5 md:px-12">
        <ScrollReveal data-testid="landing-how-heading-wrap">
          <h2
            id="how-heading"
            className="text-3xl font-bold tracking-tight text-foreground"
          >
            How it works
          </h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Three steps from verification to licensed datasets — built for trust
            and scale.
          </p>
        </ScrollReveal>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {steps.map((step, i) => (
            <ScrollReveal
              key={step.testId}
              data-testid={step.testId}
              delay={i * 0.06}
              className="rounded-2xl border border-border bg-card p-6 shadow-sm"
            >
              <span className="font-mono text-xs text-brand">0{i + 1}</span>
              <h3 className="mt-2 text-lg font-semibold text-foreground">
                {step.title}
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">{step.body}</p>
            </ScrollReveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
