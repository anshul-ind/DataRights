export type NavItem = {
  label: string;
  href: string;
  testId: string;
};

export const publicTopNav: NavItem[] = [
  { label: "Explore", href: "/datasets", testId: "nav-link-explore" },
  { label: "How it works", href: "/how-it-works", testId: "nav-link-how" },
  { label: "About", href: "/about", testId: "nav-link-about" },
];

export const contributorSidebarNav: NavItem[] = [
  { label: "Overview", href: "/contributor", testId: "sidebar-link-overview" },
  { label: "Verify", href: "/verify", testId: "sidebar-link-verify" },
  { label: "Upload", href: "/upload", testId: "sidebar-link-upload" },
  { label: "Contributions", href: "/contributions", testId: "sidebar-link-contributions" },
  { label: "Earnings", href: "/earnings", testId: "sidebar-link-earnings" },
];

export const buyerTopNav: NavItem[] = [
  { label: "Explore", href: "/datasets", testId: "buyer-nav-explore" },
  { label: "Purchased", href: "/purchased", testId: "buyer-nav-purchased" },
  { label: "Account", href: "/account", testId: "buyer-nav-account" },
];

export const adminSidebarNav: NavItem[] = [
  { label: "Overview", href: "/admin", testId: "sidebar-link-admin-overview" },
  { label: "Review", href: "/admin/review", testId: "sidebar-link-review" },
  { label: "Proofs", href: "/admin/proofs", testId: "sidebar-link-proofs" },
];
