import { CheckoutClient } from "../checkout-client";
import { PageShell } from "@/lib/ui/page-shell";

type BuyerCheckoutPageProps = {
  params: Promise<{ id: string }>;
};

export default async function BuyerCheckoutPage({
  params,
}: BuyerCheckoutPageProps) {
  const { id } = await params;

  return (
    <PageShell
      title="Checkout"
      description="Pay for a dataset license under your organization."
    >
      <CheckoutClient datasetId={id} />
    </PageShell>
  );
}
