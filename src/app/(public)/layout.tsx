import { SiteNav } from "@/lib/ui/site-nav";

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <SiteNav />
      <div className="min-h-screen bg-background">{children}</div>
    </>
  );
}
