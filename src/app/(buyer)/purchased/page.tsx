import { PurchasedClient } from "./purchased-client";
import { PageShell } from "@/lib/ui/page-shell";

export default function PurchasedPage() {
  return (
    <PageShell
      title="Purchased datasets"
      description="Licenses your organization has paid for."
    >
      <PurchasedClient />
    </PageShell>
  );
}
