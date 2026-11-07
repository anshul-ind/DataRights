import Link from "next/link";

import { adminSidebarNav, contributorSidebarNav } from "@/lib/ui/nav-config";
import { cn } from "@/lib/utils";

type Variant = "contributor" | "admin";

type AppSidebarProps = {
  variant: Variant;
  activePath: string;
};

export function AppSidebar({ variant, activePath }: AppSidebarProps) {
  const items =
    variant === "admin" ? adminSidebarNav : contributorSidebarNav;

  return (
    <aside
      className="w-full shrink-0 border-b border-border bg-card/50 md:w-[220px] md:border-b-0 md:border-r md:border-border md:bg-transparent"
      data-testid={`app-sidebar-${variant}`}
    >
      <div className="flex flex-col gap-1 p-4">
        <Link
          href="/"
          className="mb-3 text-lg font-extrabold tracking-tight text-foreground"
          data-testid="sidebar-logo"
        >
          DataRights
        </Link>
        <nav className="flex flex-col gap-1" aria-label="App">
          {items.map((item) => {
            const active = activePath === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                data-testid={item.testId}
                className={cn(
                  "min-h-11 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
