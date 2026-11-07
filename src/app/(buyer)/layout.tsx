import { SiteNav } from "@/lib/ui/site-nav";
import { buyerTopNav } from "@/lib/ui/nav-config";

export default function BuyerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <SiteNav variant="buyer" centerLinks={buyerTopNav} />
      <div className="min-h-screen bg-background">{children}</div>
    </>
  );
}
