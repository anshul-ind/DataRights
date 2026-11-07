"use client";

import type { ReactNode } from "react";

import { motion, useInView, useReducedMotion } from "motion/react";
import { useRef } from "react";

import { cn } from "@/lib/utils";

type ScrollRevealProps = {
  children: ReactNode;
  className?: string;
  /** Stagger delay in seconds (keep small: 0–0.25). */
  delay?: number;
  "data-testid"?: string;
};

/**
 * Scroll-triggered opacity + translateY only (no blur), ease-out, honors reduced motion.
 */
export function ScrollReveal({
  children,
  className,
  delay = 0,
  "data-testid": testId,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-10% 0px" });
  const reduce = useReducedMotion();

  if (reduce) {
    return (
      <div ref={ref} className={className} data-testid={testId}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      ref={ref}
      data-testid={testId}
      className={cn(className)}
      initial={{ opacity: 0, y: 16 }}
      animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: 16 }}
      transition={{ duration: 0.35, ease: "easeOut", delay }}
    >
      {children}
    </motion.div>
  );
}
