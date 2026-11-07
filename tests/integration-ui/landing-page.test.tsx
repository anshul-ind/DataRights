import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LandingPageContent } from "@/components/landing/landing-page";

import { TestProviders } from "../helpers/test-providers";

describe("Landing page (integration-ui)", () => {
  it("renders all major sections", () => {
    render(
      <TestProviders>
        <LandingPageContent />
      </TestProviders>,
    );

    expect(screen.getByTestId("landing-page")).toBeInTheDocument();
    expect(screen.getByTestId("landing-hero")).toBeInTheDocument();
    expect(screen.getByTestId("landing-trust")).toBeInTheDocument();
    expect(screen.getByTestId("landing-how-it-works")).toBeInTheDocument();
    expect(screen.getByTestId("landing-role-tabs")).toBeInTheDocument();
    expect(screen.getByTestId("landing-preview")).toBeInTheDocument();
    expect(screen.getByTestId("landing-explainer")).toBeInTheDocument();
    expect(screen.getByTestId("landing-faq")).toBeInTheDocument();
    expect(screen.getByTestId("landing-final-cta")).toBeInTheDocument();
    expect(screen.getByTestId("landing-footer")).toBeInTheDocument();
  });

  it("exposes hero tagline for screen readers", () => {
    render(
      <TestProviders>
        <LandingPageContent />
      </TestProviders>,
    );
    expect(
      screen.getByRole("heading", {
        name: /your data\. your rights\. your rewards\./i,
      }),
    ).toBeInTheDocument();
  });
});
