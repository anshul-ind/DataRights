import { ContributorShell } from "@/lib/ui/contributor-shell";

export default function ContributorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ContributorShell>{children}</ContributorShell>;
}
