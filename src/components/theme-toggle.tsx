"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, theme, setTheme } = useTheme();
  const current = resolvedTheme ?? theme ?? "light";
  const isDark = current === "dark";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      className={cn("size-11 rounded-full", className)}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      data-testid="theme-toggle"
      data-loaded="true"
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? (
        <Sun className="size-5" data-testid="theme-toggle-sun" />
      ) : (
        <Moon className="size-5" data-testid="theme-toggle-moon" />
      )}
    </Button>
  );
}
