import { LandingCtaFooter } from "@/components/landing/landing-cta-footer";
import { LandingExplainer } from "@/components/landing/landing-explainer";
import { LandingFaq } from "@/components/landing/landing-faq";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingHowItWorks } from "@/components/landing/landing-how-it-works";
import { LandingPreviewCards } from "@/components/landing/landing-preview-cards";
import { LandingRoleTabs } from "@/components/landing/landing-role-tabs";
import { LandingTrustStrip } from "@/components/landing/landing-trust-strip";

export function LandingPageContent() {
  return (
    <main data-testid="landing-page">
      <LandingHero />
      <LandingTrustStrip />
      <LandingHowItWorks />
      <LandingRoleTabs />
      <LandingPreviewCards />
      <LandingExplainer />
      <LandingFaq />
      <LandingCtaFooter />
    </main>
  );
}
