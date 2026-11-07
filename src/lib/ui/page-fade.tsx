"use client";

import type { ReactNode } from "react";

import { motion, useReducedMotion } from "motion/react";

type PageFadeProps = {
  className?: string;
  children: ReactNode;
};

export function PageFade({ className, children }: PageFadeProps) {
  const reduce = useReducedMotion();

  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
