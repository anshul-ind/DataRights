import { EarningsClient } from "./earnings-client";
import { PageShell } from "@/lib/ui/page-shell";

export default function EarningsPage() {
  return (
    <PageShell
      title="Earnings"
      description="Rewards from dataset sales and payout requests."
    >
      <EarningsClient />
    </PageShell>
  );
}
