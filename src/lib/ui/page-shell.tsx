import type { ReactNode } from "react";

import { PageFade } from "@/lib/ui/page-fade";

type PageShellProps = {
  title: string;
  description: string;
  children?: ReactNode;
};

/**
 * Inner content wrapper used by route shells across layouts.
 */
export function PageShell({ title, description, children }: PageShellProps) {
  return (
    <PageFade>
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-5 py-12 md:px-12">
        <h1 className="text-balance text-[28px] font-bold leading-tight tracking-tight text-foreground md:text-[32px]">
          {title}
        </h1>
        <p className="text-pretty text-base text-muted-foreground">{description}</p>
        {children ? <div className="mt-6 flex flex-col gap-4">{children}</div> : null}
      </div>
    </PageFade>
  );
}
