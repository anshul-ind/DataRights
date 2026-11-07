"use client";

import type { ReactNode } from "react";

import { ThemeProvider } from "next-themes";

/**
 * Minimal theme wrapper for RTL tests (mirrors root ThemeProvider behavior).
 */
export function TestProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      disableTransitionOnChange
    >
      {children}
    </ThemeProvider>
  );
}
