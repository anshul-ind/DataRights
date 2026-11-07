"use client";

import type { ReactNode } from "react";

import { usePathname } from "next/navigation";

import { AppSidebar } from "@/lib/ui/app-sidebar";

type AdminShellProps = {
  children: ReactNode;
  activePath?: string;
};

export function AdminShell({ children, activePath: activePathProp }: AdminShellProps) {
  const pathnameFromRouter = usePathname();
  const pathname = activePathProp ?? pathnameFromRouter ?? "/";

  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      <AppSidebar variant="admin" activePath={pathname} />
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
