import Link from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { publicTopNav, type NavItem } from "@/lib/ui/nav-config";
import { cn } from "@/lib/utils";

type SiteNavProps = {
  variant?: "public" | "buyer";
  centerLinks?: NavItem[];
  endSlot?: React.ReactNode;
};

const defaultPublicEnd = (
  <>
    <ThemeToggle />
    <Link
      href="/login"
      className="min-h-11 min-w-11 px-3 py-2.5 text-sm font-medium text-foreground underline-offset-4 hover:underline"
      data-testid="nav-login"
    >
      Log in
    </Link>
    <Link
      href="/verify"
      className={cn(
        buttonVariants({ variant: "default", size: "lg" }),
        "min-h-11 rounded-full px-6",
      )}
      data-testid="nav-start-contributing"
    >
      Start contributing
    </Link>
  </>
);

const defaultBuyerEnd = (
  <>
    <ThemeToggle />
    <Link
      href="/account"
      className={cn(
        buttonVariants({ variant: "default", size: "lg" }),
        "min-h-11 rounded-full px-6",
      )}
      data-testid="nav-account-pill"
    >
      Account
    </Link>
  </>
);

export function SiteNav({
  variant = "public",
  centerLinks,
  endSlot,
}: SiteNavProps) {
  const links = centerLinks ?? publicTopNav;
  const end =
    endSlot ?? (variant === "buyer" ? defaultBuyerEnd : defaultPublicEnd);

  return (
    <header
      className="sticky top-0 z-50 border-b border-border/80 bg-background/90 backdrop-blur-md"
      data-testid="site-nav"
    >
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-5 py-4 md:px-12">
        <Link
          href="/"
          className="min-h-11 shrink-0 text-lg font-extrabold tracking-tight text-foreground"
          data-testid="nav-logo"
        >
          DataRights
        </Link>

        <nav
          className="hidden min-h-11 items-center gap-1 md:flex"
          aria-label="Primary"
        >
          {links.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              data-testid={item.testId}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <form
          role="search"
          aria-label="Site search"
          className="mx-auto hidden max-w-md flex-1 items-center gap-2 lg:flex"
          data-testid="nav-search-form"
        >
          <Input
            type="search"
            placeholder="Search datasets…"
            className="rounded-full border-input bg-card pl-4"
            data-testid="nav-search-input"
            name="q"
          />
          <Button
            type="submit"
            className="rounded-full bg-primary text-primary-foreground"
            data-testid="nav-search-submit"
          >
            Search
          </Button>
        </form>

        <div className="flex min-h-11 shrink-0 items-center gap-2">{end}</div>
      </div>
    </header>
  );
}
