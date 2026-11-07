"use client";

import type { ReactNode } from "react";

import { usePathname } from "next/navigation";

import { AppSidebar } from "@/lib/ui/app-sidebar";

type ContributorShellProps = {
  children: ReactNode;
  /** Override active path (tests); defaults to current pathname from the router. */
  activePath?: string;
};

export function ContributorShell({
  children,
  activePath: activePathProp,
}: ContributorShellProps) {
  const pathnameFromRouter = usePathname();
  const pathname = activePathProp ?? pathnameFromRouter ?? "/";

  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      <AppSidebar variant="contributor" activePath={pathname} />
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
