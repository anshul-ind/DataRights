import { describe, expect, it } from "vitest";

import {
  adminSidebarNav,
  buyerTopNav,
  contributorSidebarNav,
  publicTopNav,
} from "@/lib/ui/nav-config";

describe("nav-config", () => {
  it("public top nav includes explore and routes start with /", () => {
    expect(publicTopNav.length).toBeGreaterThanOrEqual(2);
    for (const item of publicTopNav) {
      expect(item.href.startsWith("/")).toBe(true);
    }
    expect(publicTopNav.some((i) => i.href === "/datasets")).toBe(true);
  });

  it("contributor sidebar includes upload", () => {
    expect(contributorSidebarNav.some((i) => i.href === "/upload")).toBe(true);
  });

  it("buyer top nav includes checkout surface", () => {
    expect(buyerTopNav.some((i) => i.href === "/datasets")).toBe(true);
  });

  it("admin sidebar includes proofs", () => {
    expect(adminSidebarNav.some((i) => i.href === "/admin/proofs")).toBe(true);
  });
});
