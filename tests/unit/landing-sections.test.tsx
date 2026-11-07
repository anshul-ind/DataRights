import type { ReactElement } from "react";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { LandingCtaFooter } from "@/components/landing/landing-cta-footer";
import { LandingExplainer } from "@/components/landing/landing-explainer";
import { LandingFaq } from "@/components/landing/landing-faq";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingHowItWorks } from "@/components/landing/landing-how-it-works";
import { LandingPreviewCards } from "@/components/landing/landing-preview-cards";
import { LandingRoleTabs } from "@/components/landing/landing-role-tabs";
import { LandingTrustStrip } from "@/components/landing/landing-trust-strip";

import { TestProviders } from "../helpers/test-providers";

function renderWithTheme(ui: ReactElement) {
  return render(<TestProviders>{ui}</TestProviders>);
}

describe("Landing sections (unit)", () => {
  it("LandingHero shows tagline and primary CTAs", () => {
    renderWithTheme(<LandingHero />);
    expect(
      screen.getByRole("heading", {
        name: /your data\. your rights\. your rewards\./i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("landing-cta-contribute")).toHaveAttribute(
      "href",
      "/verify",
    );
    expect(screen.getByTestId("landing-cta-buy")).toHaveAttribute(
      "href",
      "/datasets",
    );
  });

  it("LandingTrustStrip lists partners", () => {
    render(<LandingTrustStrip />);
    expect(screen.getByTestId("trust-world-id")).toHaveTextContent("World ID");
    expect(screen.getByTestId("trust-0g")).toHaveTextContent("0G");
    expect(screen.getByTestId("trust-hedera")).toHaveTextContent("Hedera");
  });

  it("LandingHowItWorks renders three steps", () => {
    render(<LandingHowItWorks />);
    expect(screen.getByTestId("how-step-1")).toBeInTheDocument();
    expect(screen.getByTestId("how-step-2")).toBeInTheDocument();
    expect(screen.getByTestId("how-step-3")).toBeInTheDocument();
  });

  it("LandingRoleTabs switches panels", async () => {
    const user = userEvent.setup();
    renderWithTheme(<LandingRoleTabs />);
    expect(screen.getByTestId("role-panel-contributor")).toBeVisible();
    await user.click(screen.getByTestId("role-tab-buyer"));
    expect(screen.getByTestId("role-panel-buyer")).toBeVisible();
  });

  it("LandingPreviewCards shows fixture badge", () => {
    render(<LandingPreviewCards />);
    expect(screen.getByTestId("landing-fixture-badge")).toHaveTextContent(
      /temporary fixtures/i,
    );
  });

  it("LandingExplainer lists quality rows", () => {
    renderWithTheme(<LandingExplainer />);
    expect(screen.getByTestId("explainer-consent")).toBeInTheDocument();
    expect(screen.getByTestId("explainer-provenance")).toBeInTheDocument();
    expect(screen.getByTestId("explainer-license")).toBeInTheDocument();
  });

  it("LandingFaq details expand", async () => {
    const user = userEvent.setup();
    render(<LandingFaq />);
    const details = screen.getByTestId("faq-payouts");
    expect(details).not.toHaveAttribute("open");
    await user.click(screen.getByText(/how do contributors get paid/i));
    expect(details).toHaveAttribute("open");
  });

  it("LandingCtaFooter links to product routes", () => {
    render(<LandingCtaFooter />);
    expect(screen.getByTestId("landing-footer-cta-contribute")).toHaveAttribute(
      "href",
      "/verify",
    );
    expect(screen.getByTestId("landing-footer-cta-buy")).toHaveAttribute(
      "href",
      "/datasets",
    );
    expect(screen.getByTestId("footer-link-datasets")).toHaveAttribute(
      "href",
      "/datasets",
    );
  });
});
