import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AppSidebar } from "@/lib/ui/app-sidebar";
import { SiteNav } from "@/lib/ui/site-nav";
import { TestProviders } from "../helpers/test-providers";

describe("Phase 1 layout shells", () => {
  it("SiteNav renders logo and search landmark", () => {
    render(
      <TestProviders>
        <SiteNav />
      </TestProviders>,
    );
    expect(screen.getByTestId("site-nav")).toBeInTheDocument();
    expect(
      screen.getByRole("search", { name: /site search/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("nav-logo")).toBeInTheDocument();
  });

  it("contributor AppSidebar highlights active path", () => {
    render(<AppSidebar variant="contributor" activePath="/upload" />);
    const upload = screen.getByTestId("sidebar-link-upload");
    expect(upload.getAttribute("aria-current")).toBe("page");
  });
});
