import Link from "next/link";

import { publicTopNav } from "@/lib/ui/nav-config";
import { buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export function LandingCtaFooter() {
  return (
    <>
      <section
        aria-labelledby="final-cta-heading"
        className="bg-brand-soft py-16 dark:bg-muted/40 md:py-20"
        data-testid="landing-final-cta"
      >
        <div className="mx-auto max-w-[1360px] px-5 text-center md:px-12">
          <h2
            id="final-cta-heading"
            className="text-3xl font-bold tracking-tight text-foreground"
          >
            Ready to contribute or license?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
            Join verified contributors or browse datasets for your next model
            training cycle.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              href="/verify"
              className={cn(
                buttonVariants({ variant: "default", size: "lg" }),
                "min-h-11 rounded-full px-8",
              )}
              data-testid="landing-footer-cta-contribute"
            >
              Contribute
            </Link>
            <Link
              href="/datasets"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "min-h-11 rounded-full border-border bg-card px-8",
              )}
              data-testid="landing-footer-cta-buy"
            >
              Buy datasets
            </Link>
          </div>
        </div>
      </section>

      <footer
        className="border-t border-border/60 bg-background py-12"
        data-testid="landing-footer"
      >
        <div className="mx-auto flex max-w-[1360px] flex-col gap-8 px-5 md:flex-row md:items-start md:justify-between md:px-12">
          <div>
            <p className="text-lg font-extrabold tracking-tight text-foreground">
              DataRights
            </p>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
              Human-activity video datasets with verified contributors and clear
              licenses.
            </p>
          </div>
          <nav aria-label="Footer">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Product
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {publicTopNav.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-sm text-foreground/90 hover:underline"
                    data-testid={`footer-link-${item.href.replace(/^\//, "").replace(/\//g, "-") || "home"}`}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <Separator className="mx-auto mt-10 max-w-[1360px] bg-border/60" />
        <p className="mx-auto mt-6 max-w-[1360px] px-5 text-center text-xs text-muted-foreground md:px-12">
          © {new Date().getFullYear()} DataRights. All rights reserved.
        </p>
      </footer>
    </>
  );
}
