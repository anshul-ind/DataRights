import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { landingDatasetFixtures } from "@/lib/fixtures/landing-datasets";

export function LandingPreviewCards() {
  return (
    <section
      aria-labelledby="preview-heading"
      className="border-b border-border/60 bg-background py-16 md:py-20"
      data-testid="landing-preview"
    >
      <div className="mx-auto max-w-[1360px] px-5 md:px-12">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h2
              id="preview-heading"
              className="text-3xl font-bold tracking-tight text-foreground"
            >
              Dataset previews
            </h2>
            <p className="mt-2 max-w-2xl text-muted-foreground">
              Placeholder cards — swap for live marketplace data in Sprint 2.
            </p>
          </div>
          <Badge variant="secondary" className="w-fit" data-testid="landing-fixture-badge">
            Temporary fixtures
          </Badge>
        </div>
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {landingDatasetFixtures.map((ds) => (
            <li key={ds.id}>
              <Card
                data-testid={`landing-preview-card-${ds.id}`}
                className="rounded-2xl border-border shadow-sm transition-shadow hover:shadow-md"
              >
                <CardHeader>
                  <CardTitle className="text-lg">{ds.title}</CardTitle>
                  <CardDescription>
                    {ds.clips.toLocaleString()} clips · fixture ID{" "}
                    <span className="font-mono text-xs">{ds.id}</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-1">
                  {ds.tags.map((t) => (
                    <Badge key={t} variant="outline" className="font-normal">
                      {t}
                    </Badge>
                  ))}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          See all datasets in{" "}
          <Link href="/datasets" className="font-medium text-brand underline-offset-4 hover:underline">
            Explore
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
