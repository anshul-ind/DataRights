import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import PublicLayout from "@/app/(public)/layout";
import BuyerLayout from "@/app/(buyer)/layout";
import ContributorLayout from "@/app/(contributor)/layout";
import AdminLayout from "@/app/(admin)/layout";
import { ContributorShell } from "@/lib/ui/contributor-shell";
import { AdminShell } from "@/lib/ui/admin-shell";
import { TestProviders } from "../helpers/test-providers";

vi.mock("next/navigation", () => ({
  usePathname: () => "/upload",
}));

describe("Phase 1 route shells (integration)", () => {
  it("public layout wraps content with SiteNav", () => {
    render(
      <TestProviders>
        <PublicLayout>
          <p>child</p>
        </PublicLayout>
      </TestProviders>,
    );
    expect(screen.getByTestId("site-nav")).toBeInTheDocument();
    expect(screen.getByText("child")).toBeInTheDocument();
  });

  it("buyer layout uses buyer nav links", () => {
    render(
      <TestProviders>
        <BuyerLayout>
          <p>buyer</p>
        </BuyerLayout>
      </TestProviders>,
    );
    expect(screen.getByTestId("buyer-nav-explore")).toBeInTheDocument();
    expect(screen.getByText("buyer")).toBeInTheDocument();
  });

  it("contributor shell includes sidebar with active link", () => {
    render(
      <ContributorShell activePath="/upload">
        <p>contrib</p>
      </ContributorShell>,
    );
    expect(screen.getByTestId("app-sidebar-contributor")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-link-upload")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByText("contrib")).toBeInTheDocument();
  });

  it("admin shell includes admin sidebar", () => {
    render(
      <AdminShell activePath="/admin/review">
        <p>admin</p>
      </AdminShell>,
    );
    expect(screen.getByTestId("app-sidebar-admin")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-link-review")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("contributor layout composes ContributorShell", () => {
    render(
      <ContributorLayout>
        <span>from-layout</span>
      </ContributorLayout>,
    );
    expect(screen.getByTestId("app-sidebar-contributor")).toBeInTheDocument();
    expect(screen.getByText("from-layout")).toBeInTheDocument();
  });

  it("admin layout composes AdminShell", () => {
    render(
      <AdminLayout>
        <span>admin-main</span>
      </AdminLayout>,
    );
    expect(screen.getByTestId("app-sidebar-admin")).toBeInTheDocument();
    expect(screen.getByText("admin-main")).toBeInTheDocument();
  });
});
