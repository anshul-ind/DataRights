export function LandingTrustStrip() {
  const items = [
    { name: "World ID", testId: "trust-world-id" },
    { name: "0G", testId: "trust-0g" },
    { name: "Hedera", testId: "trust-hedera" },
  ];

  return (
    <section
      aria-label="Trusted by"
      className="border-b border-border/60 bg-background py-8"
      data-testid="landing-trust"
    >
      <div className="mx-auto flex max-w-[1360px] flex-col items-center gap-4 px-5 md:px-12">
        <p className="text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Verified stack
        </p>
        <ul className="flex flex-wrap items-center justify-center gap-8 md:gap-14">
          {items.map((item) => (
            <li
              key={item.testId}
              data-testid={item.testId}
              className="text-sm font-bold text-foreground/80"
            >
              {item.name}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
