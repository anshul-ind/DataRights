const faqs = [
  {
    q: "How do contributors get paid?",
    a: "Payouts are tied to licensed use of your clips. Details appear in your contributor dashboard as licenses sell.",
    id: "payouts",
  },
  {
    q: "What do buyers receive?",
    a: "Structured access to the dataset under the stated license — usage scope, duration, and any regional limits are defined before purchase.",
    id: "buyers-receive",
  },
  {
    q: "Is my identity public?",
    a: "Verification proves you are a unique human; public profiles use the display settings you choose.",
    id: "identity",
  },
];

export function LandingFaq() {
  return (
    <section
      aria-labelledby="faq-heading"
      className="border-b border-border/60 bg-background py-16 md:py-20"
      data-testid="landing-faq"
    >
      <div className="mx-auto max-w-[840px] px-5 md:px-12">
        <h2
          id="faq-heading"
          className="text-3xl font-bold tracking-tight text-foreground"
        >
          FAQ
        </h2>
        <p className="mt-2 text-muted-foreground">
          Short answers — full policy pages ship with compliance review.
        </p>
        <div className="mt-8 flex flex-col gap-3">
          {faqs.map((item) => (
            <details
              key={item.id}
              data-testid={`faq-${item.id}`}
              className="group rounded-2xl border border-border bg-card px-5 py-4 open:shadow-sm"
            >
              <summary className="cursor-pointer list-none text-left text-base font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                {item.q}
              </summary>
              <p className="mt-3 text-sm text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
