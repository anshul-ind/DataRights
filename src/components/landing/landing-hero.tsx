"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";

import { buttonVariants } from "@/components/ui/button";
import { landingDatasetFixtures } from "@/lib/fixtures/landing-datasets";
import { cn } from "@/lib/utils";

export function LandingHero() {
  const reduce = useReducedMotion();

  return (
    <section
      id="hero"
      aria-labelledby="landing-hero-heading"
      className="relative overflow-hidden border-b border-border/60 hero-gradient"
      data-testid="landing-hero"
    >
      <div className="pointer-events-none absolute inset-0 opacity-40">
        <div className="absolute -left-20 top-20 h-72 w-72 rounded-full bg-brand/25 blur-3xl" />
        <div className="absolute -right-10 bottom-10 h-64 w-64 rounded-full bg-purple/20 blur-3xl" />
      </div>

      <div className="relative mx-auto flex max-w-[1360px] flex-col gap-10 px-5 py-16 md:flex-row md:items-center md:gap-12 md:px-12 md:py-24">
        <div className="max-w-xl flex-1">
          {!reduce && (
            <motion.p
              className="mb-4 inline-block rounded-full border border-border/80 bg-card/80 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-sm"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: "easeOut" }}
              data-testid="landing-hero-eyebrow"
            >
              Human-activity video datasets · verified contributors
            </motion.p>
          )}
          {reduce && (
            <p
              className="mb-4 inline-block rounded-full border border-border/80 bg-card/80 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-sm"
              data-testid="landing-hero-eyebrow"
            >
              Human-activity video datasets · verified contributors
            </p>
          )}
          <h1
            id="landing-hero-heading"
            className="text-balance text-4xl font-extrabold tracking-tight text-foreground md:text-5xl"
          >
            Your Data. Your Rights. Your Rewards.
          </h1>
          <p className="mt-4 text-pretty text-lg text-muted-foreground">
            License real-world activity clips for training with consent,
            provenance, and payouts that respect contributors.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/verify"
              className={cn(
                buttonVariants({ variant: "default", size: "lg" }),
                "min-h-11 rounded-full px-8",
              )}
              data-testid="landing-cta-contribute"
            >
              Contribute
            </Link>
            <Link
              href="/datasets"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "min-h-11 rounded-full border-border bg-card/80 px-8 backdrop-blur-sm",
              )}
              data-testid="landing-cta-buy"
            >
              Buy datasets
            </Link>
          </div>
        </div>

        <div
          className="relative mx-auto h-[min(420px,55vw)] w-full max-w-md flex-1 md:mx-0"
          data-testid="landing-hero-float"
        >
          {landingDatasetFixtures.slice(0, 3).map((ds, i) => {
            const positions = [
              "left-0 top-2 md:left-2",
              "right-0 top-24 md:right-2",
              "left-1/2 top-[200px] -translate-x-1/2 md:top-[180px]",
            ];
            return (
              <motion.div
                key={ds.id}
                className={cn(
                  "absolute w-[min(100%,260px)] rounded-2xl border border-border bg-card p-4 shadow-lg backdrop-blur-sm",
                  positions[i],
                )}
                initial={reduce ? false : { opacity: 0, y: 20 }}
                animate={
                  reduce
                    ? { opacity: 1, y: 0 }
                    : {
                        opacity: 1,
                        y: [0, -6, 0],
                      }
                }
                transition={{
                  opacity: { duration: 0.35, ease: "easeOut", delay: i * 0.06 },
                  y: reduce
                    ? { duration: 0 }
                    : {
                        duration: 3.5 + i * 0.4,
                        repeat: Infinity,
                        ease: "easeInOut",
                        delay: i * 0.15,
                      },
                }}
                data-testid={`landing-float-card-${ds.id}`}
              >
                <p className="text-sm font-semibold text-foreground">
                  {ds.title}
                </p>
                <p className="mt-1 font-mono text-xs text-muted-foreground">
                  {ds.clips.toLocaleString()} clips · fixture
                </p>
                <div className="mt-3 flex flex-wrap gap-1">
                  {ds.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
