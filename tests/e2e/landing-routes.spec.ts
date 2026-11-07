import { expect, test } from "@playwright/test";

type LandingLink = {
  name: string;
  testId: string;
  path: string;
  /** Protected app route: a guest is redirected to /login?next=… */
  guestRedirect?: boolean;
  /** Open the Buyer tab before this control (it's hidden under Contributor by default). */
  openBuyerTab?: boolean;
};

const landingLinks: LandingLink[] = [
  {
    name: "hero contribute",
    testId: "landing-cta-contribute",
    path: "/verify",
    guestRedirect: true,
  },
  { name: "hero buy", testId: "landing-cta-buy", path: "/datasets" },
  {
    name: "footer contribute",
    testId: "landing-footer-cta-contribute",
    path: "/verify",
    guestRedirect: true,
  },
  { name: "footer buy", testId: "landing-footer-cta-buy", path: "/datasets" },
  {
    name: "role contributor",
    testId: "landing-role-cta-contributor",
    path: "/verify",
    guestRedirect: true,
  },
  {
    name: "role buyer",
    testId: "landing-role-cta-buyer",
    path: "/datasets",
    openBuyerTab: true,
  },
];

async function assertCtaResolves(page: import("@playwright/test").Page) {
  for (const link of landingLinks) {
    if (link.openBuyerTab) {
      const roles = page.getByTestId("landing-role-tabs");
      await roles.scrollIntoViewIfNeeded();
      const buyerTab = page.getByTestId("role-tab-buyer");
      await buyerTab.click();
      await expect(buyerTab).toHaveAttribute("aria-selected", "true", {
        timeout: 10_000,
      });
    }
    const control = page.getByTestId(link.testId);
    await expect(control).toBeVisible();
    const href = await control.getAttribute("href");
    expect(href, link.name).toBe(link.path);
    await control.click();
    if (link.guestRedirect) {
      await expect(page).toHaveURL(/\/login(\?|$)/, { timeout: 10_000 });
    } else {
      await expect(page).toHaveURL(
        new RegExp(`${link.path.replace("/", "\\/")}$`),
      );
    }
    await page.goBack();
    await expect(page).toHaveURL(/\//);
  }
}

async function assertThemeToggleAndDarkCtas(
  page: import("@playwright/test").Page,
) {
  await page.goto("/");
  await expect(page.getByTestId("theme-toggle")).toBeVisible();

  await page.evaluate(() => {
    document.documentElement.classList.remove("dark");
  });
  await expect(page.locator("html")).not.toHaveClass(/dark/);

  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html")).toHaveClass(/dark/, { timeout: 15_000 });

  await assertCtaResolves(page);
}

test.describe("Landing CTAs and nav (light then dark)", () => {
  test.setTimeout(90_000);

  test("resolves CTAs in light theme", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      document.documentElement.classList.remove("dark");
    });
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    await assertCtaResolves(page);

    const nav = page.getByTestId("site-nav");
    for (const label of ["Explore", "How it works", "About"] as const) {
      const locator = nav.getByRole("link", { name: label });
      await expect(locator).toBeVisible();
      await locator.click();
      await expect(page).not.toHaveURL(/\/$/);
      await page.goto("/");
    }

    await expect(page.getByTestId("nav-login")).toHaveAttribute("href", "/login");
    await expect(page.getByTestId("nav-start-contributing")).toHaveAttribute(
      "href",
      "/verify",
    );
  });

  test("resolves CTAs after switching to dark theme", async ({ page }) => {
    await assertThemeToggleAndDarkCtas(page);
  });
});
