import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageShell } from "@/lib/ui/page-shell";

describe("PageShell", () => {
  it("renders the title and description", () => {
    render(
      <PageShell
        title="Test title"
        description="Test description line for Phase 0 shell."
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Test title", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Test description line for Phase 0 shell."),
    ).toBeInTheDocument();
  });
});
