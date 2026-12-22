import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function login(page: Page, role = "owner", shop = "porto-gentlemen") {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(`${role}@${shop}.example`);
  await page
    .getByLabel("Password", { exact: true })
    .fill(
      shop === "atelier-lisboa"
        ? "LisboaDemo!2026"
        : role === "staff"
          ? "StaffDemo!2026"
          : "PortoDemo!2026",
    );
  await page.getByRole("button", { name: "Sign in to your workspace" }).click();
  await expect(page).toHaveURL(`/workspace/${shop}`);
}
test("authentication protects private pages and invalid credentials fail clearly", async ({
  page,
}) => {
  await page.goto("/workspace/porto-gentlemen/services");
  await expect(page).toHaveURL("/login");
  await page.getByLabel("Email address").fill("nobody@example.com");
  await page.getByLabel("Password", { exact: true }).fill("not-a-password");
  await page.getByRole("button", { name: "Sign in to your workspace" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Unable to sign in" }),
  ).toBeVisible();
});
test("service edits survive reload and can be restored", async ({ page }) => {
  await login(page);
  await page.getByRole("link", { name: "Services", exact: true }).click();
  const card = page.locator("article").filter({
    has: page.getByRole("heading", { name: "Signature cut", exact: true }),
  });
  await card.getByRole("button", { name: "Edit service" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Price (€)").fill("29.50");
  await dialog
    .getByRole("button", { name: "Save service", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toContainText("Service updated");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.reload();
  await expect(card).toContainText("€29.50");
  await card.getByRole("button", { name: "Edit service" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Price (€)").fill("28.00");
  await dialog
    .getByRole("button", { name: "Save service", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toContainText("Service updated");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  page.once("dialog", (confirmation) => confirmation.accept());
  await card.getByRole("button", { name: "Archive service" }).click();
  await expect(page.getByRole("status")).toContainText("Service archived");
  await expect(card).toHaveCount(0);
  await page.goto("http://porto-gentlemen.localhost:3000");
  await expect(
    page.getByRole("heading", { name: "Signature cut", exact: true }),
  ).toHaveCount(0);
  await page.goto("http://127.0.0.1:3000/workspace/porto-gentlemen/services");
  await page.getByRole("button", { name: /^Archived ·/ }).click();
  const archivedCard = page.locator("article").filter({
    has: page.getByRole("heading", { name: "Signature cut", exact: true }),
  });
  await expect(archivedCard).toContainText("Archived");
  await archivedCard.getByRole("button", { name: "Restore service" }).click();
  await expect(page.getByRole("status")).toContainText("Service restored");
  await expect(archivedCard).toHaveCount(0);
  await page.getByRole("button", { name: /^Current ·/ }).click();
  await expect(card).toBeVisible();
  await page.getByLabel("Search services").fill("beard");
  await expect(page.locator(".service-card")).toHaveCount(3);
});
test("shop hours, breaks and closures persist through the owner flow", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("link", { name: "Opening hours", exact: true }).click();
  await page.getByLabel("Tuesday closing time").fill("18:00");
  await page.getByRole("button", { name: "Save working hours" }).click();
  await expect(page.getByRole("status")).toContainText("Working hours saved");
  await page.reload();
  await expect(page.getByLabel("Tuesday closing time")).toHaveValue("18:00");
  await page.getByLabel("Tuesday closing time").fill("19:00");
  await page.getByRole("button", { name: "Save working hours" }).click();
  await expect(page.getByRole("status")).toContainText("Working hours saved");
  await page.getByRole("button", { name: "Add closure", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Browser test closure");
  await dialog.getByLabel("First day").fill("2027-01-01");
  await dialog.getByLabel("Last day (inclusive)").fill("2027-01-01");
  await dialog
    .getByRole("button", { name: "Add closure", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toContainText("Closure added");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  const row = page
    .locator(".exception-row")
    .filter({ hasText: "Browser test closure" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Remove exception" }).click();
  await expect(row).toHaveCount(0);
});
test("staff profiles and service assignments save atomically", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("link", { name: "Team", exact: true }).click();
  const card = page.locator("article").filter({
    has: page.getByRole("heading", { name: "Rafael Costa", exact: true }),
  });
  await card.getByRole("link", { name: "Profile & working hours" }).click();
  await page.getByRole("button", { name: "Edit profile" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Role / title").fill("Senior barber · Fades");
  await dialog.getByLabel("Signature cut", { exact: true }).uncheck();
  await dialog.getByRole("button", { name: "Save team member" }).click();
  await expect(dialog.getByRole("status")).toContainText("Team member updated");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Edit profile" }).click();
  await expect(dialog.getByLabel("Role / title")).toHaveValue(
    "Senior barber · Fades",
  );
  await expect(
    dialog.getByLabel("Signature cut", { exact: true }),
  ).not.toBeChecked();
  await dialog.getByLabel("Role / title").fill("Senior barber");
  await dialog.getByLabel("Signature cut", { exact: true }).check();
  await dialog.getByRole("button", { name: "Save team member" }).click();
  await expect(dialog.getByRole("status")).toContainText("Team member updated");
});
test("branding reaches the verified public domain without leaking another shop", async ({
  page,
  browser,
}) => {
  await login(page);
  await page.getByRole("link", { name: "Brand & business" }).click();
  const brandColour = page.getByLabel("Brand colour");
  const originalColour = await brandColour.inputValue();
  await page
    .getByLabel("Tagline", { exact: true })
    .fill("A cut above, together.");
  await brandColour.fill("#c62828");
  await page.getByRole("button", { name: "Save business details" }).click();
  await expect(page.getByRole("status")).toContainText(
    "business details are saved",
  );
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto("http://porto-gentlemen.localhost:3000");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText(
    "A cut above, together.",
  );
  await expect(guest.locator(".shop-page")).toHaveCSS(
    "--shop-accent",
    "#c62828",
  );
  await expect(guest.locator(".shop-visit")).toHaveCSS(
    "background-color",
    "rgb(246, 221, 221)",
  );
  await expect(guest.locator(".shop-hero-mark")).toHaveCSS(
    "background-color",
    "rgb(198, 40, 40)",
  );
  await guest.screenshot({
    path: "test-results/branded-customer-page.png",
    fullPage: true,
  });
  expect(
    (
      await new AxeBuilder({ page: guest })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await expect(guest.locator("body")).not.toContainText("Atelier Lisboa");
  await expect(guest.locator("body")).not.toContainText("owner@");
  await expect(
    guest.getByText(
      "Demo bookings are saved locally; no payments are accepted.",
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await guest.getByRole("link", { name: "Book a visit", exact: true }).click();
  await expect(guest).toHaveURL("http://porto-gentlemen.localhost:3000/book");
  await expect(guest.locator(".booking-page")).toHaveCSS(
    "--shop-accent",
    "#c62828",
  );
  await expect(guest.locator(".booking-step").first()).toHaveCSS(
    "background-color",
    "rgb(251, 240, 240)",
  );
  expect(
    (
      await new AxeBuilder({ page: guest })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page
    .getByLabel("Tagline", { exact: true })
    .fill("Good hair. Good company.");
  await brandColour.fill(originalColour);
  await page.getByRole("button", { name: "Save business details" }).click();
  await expect(page.getByRole("status")).toContainText(
    "business details are saved",
  );
  await guest.goto("http://atelier-lisboa.localhost:3000");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText(
    "Made for your everyday.",
  );
  await expect(guest.locator("body")).not.toContainText("Porto Gentlemen");
  await guestContext.close();
});
test("owner can set separate workspace and public languages", async ({
  page,
  browser,
}) => {
  await login(page);
  await page.getByRole("link", { name: "Brand & business" }).click();
  await page.getByLabel("Owner workspace language").selectOption("pt");
  await page.getByLabel("Public shop and booking language").selectOption("pt");
  await page.getByRole("button", { name: "Save language settings" }).click();
  await expect(page.getByRole("status")).toContainText("Idiomas guardados");
  await expect(page.getByRole("link", { name: "Visão geral" })).toBeVisible();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto("http://porto-gentlemen.localhost:3000");
  await expect(
    guest.getByRole("link", { name: "Marcar uma visita", exact: true }),
  ).toBeVisible();
  await guest
    .getByRole("link", { name: "Marcar uma visita", exact: true })
    .click();
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText(
    "Marque a sua próxima visita.",
  );
  await expect(guest.getByLabel("Serviço")).toBeVisible();
  await guestContext.close();

  await page.getByLabel("Idioma da área do proprietário").selectOption("en");
  await page
    .getByLabel("Idioma da página pública e das marcações")
    .selectOption("en");
  await page.getByRole("button", { name: "Guardar idiomas" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Language settings saved",
  );
  await expect(page.getByRole("link", { name: "Overview" })).toBeVisible();
});
test("other tenants and staff cannot enter management actions", async ({
  page,
}) => {
  await login(page, "owner", "atelier-lisboa");
  await page.goto("/workspace/porto-gentlemen/services");
  await expect(
    page.getByRole("heading", { name: "This page isn’t available." }),
  ).toBeVisible();
  await page.goto("/workspace/atelier-lisboa");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "staff");
  await page.getByRole("link", { name: "Services", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Add service", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit service" })).toHaveCount(
    0,
  );
});
test("mobile navigation and the customer page fit a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: "Opening hours", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your regular rhythm." }),
  ).toBeVisible();
  const days = page.locator(".day-toggle");
  await expect(days).toHaveCount(7);
  const positions = await days
    .locator("span")
    .evaluateAll((labels) =>
      labels.map((label) => label.getBoundingClientRect().left),
    );
  expect(new Set(positions).size).toBe(1);
  await expect(days.first()).toHaveCSS("min-height", "44px");
  const field = page.locator(".time-range input").first();
  await expect(field).toHaveCSS("font-size", "16px");
  await expect(field).toHaveCSS("border-radius", "8px");
  await field.focus();
  await expect(field).toHaveCSS("outline-style", "solid");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/owner-mobile.png",
    fullPage: true,
  });
  await page.goto("http://porto-gentlemen.localhost:3000");
  await expect(
    page.getByRole("heading", { name: "Good hair. Good company." }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/customer-mobile.png",
    fullPage: true,
  });
});

test("mobile menu isolates focus, dismisses and restores the trigger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page);
  const trigger = page.getByRole("button", { name: "Open menu" });
  const drawer = page.getByRole("dialog", { name: "Main navigation" });
  const close = page.getByRole("button", { name: "Close menu" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(drawer).toBeVisible();
  await expect(close).toHaveCount(1);
  await expect(close).toBeFocused();
  await page.screenshot({ path: "test-results/menu-narrow.png" });
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(drawer.getByRole("link", { name: "Overview" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).overflow,
    ),
  ).toBe("hidden");
  await page.keyboard.press("Tab");
  await expect(drawer.getByRole("link", { name: "Overview" })).toBeFocused();
  await page.locator("#main-content").evaluate((el) => el.focus());
  await expect(drawer.getByRole("link", { name: "Overview" })).toBeFocused();
  expect(
    (
      await new AxeBuilder({ page })
        .include("#workspace-menu")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await page.mouse.click(313, 200);
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await close.click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(drawer).toBeHidden();
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).overflow,
    ),
  ).not.toBe("hidden");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("staff can skip navigation and mobile links respect their role", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "staff");
  await page.reload();
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  const open = page.getByRole("button", { name: "Open menu" });
  await open.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("link", { name: /Revenue/ })).toHaveCount(0);
  await drawer.getByRole("link", { name: "Calendar" }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(drawer).toBeHidden();
  await open.click();
  await expect(drawer.getByRole("link", { name: "Calendar" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("daily priorities, comparison rows and unsaved edits work at phone widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await expect(page.locator(".daily-actions a").first()).toBeInViewport();
  const base = "/workspace/porto-gentlemen";
  for (const path of [
    "customers",
    "services",
    "settings",
    "hours",
    "revenue-recovery",
    "revenue-protection",
    "revenue-intelligence",
  ]) {
    await page.goto(base + "/" + path);
    await expect(page.locator("h1").first()).toBeVisible();
    for (const width of [390, 320, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        path + " at " + width,
      ).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    if (path === "customers")
      await expect(page.locator(".customer-row h2").first()).toBeInViewport();
    if (path === "services") {
      await page.getByRole("button", { name: "Compact view" }).click();
      await expect(page.locator(".service-compact")).toHaveCount(0);
    }
    if (path === "settings") {
      await page
        .locator(".edit-form input:not([type=hidden])")
        .first()
        .fill("Preview edits");
      await expect(page.getByText("Unsaved changes")).toBeVisible();
    }
    if (path === "hours") {
      await page.getByRole("switch").first().click();
      await expect(page.getByText("Unsaved changes")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Save working hours" }),
      ).toBeInViewport();
    }
  }
});

test("empty calendar preserves the barber and recovery filters preserve the date", async ({
  page,
}) => {
  await login(page);
  const base = "/workspace/porto-gentlemen";
  const staff = "30000000-0000-4000-8000-000000000001";
  await page.goto(base + "/calendar?day=2020-01-01&staff=" + staff);
  const next = page.getByRole("link", { name: /Next day with bookings/ });
  await expect(next).toHaveAttribute("href", new RegExp("staff=" + staff));
  await next.click();
  await expect(page.locator(".appointment-confirmed").first()).toBeVisible();
  await expect(page.locator("select[name=staff]")).toHaveValue(staff);
  await page.goto(base + "/revenue-recovery");
  const day = await page.locator("#openings input[type=date]").inputValue();
  await page.getByRole("link", { name: "Matches only" }).click();
  await expect(
    page.getByRole("link", { name: "Show all slots" }),
  ).toBeVisible();
  await expect(page.locator("#openings input[type=date]")).toHaveValue(day);
  await expect(
    page
      .locator(".customer-matches summary")
      .filter({ hasText: "Recommendations (0)" }),
  ).toHaveCount(0);
  await page.goto(base + "/opportunities/rebooking");
  await page.getByRole("link", { name: "Review only" }).click();
  await expect(page.getByText("No marketing opt-in").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Record outreach" }),
  ).toHaveCount(0);
});

test.describe("12-hour schedule controls", () => {
  test.use({ locale: "en-US", viewport: { width: 320, height: 844 } });
  test("opening and break times fit the schedule panel", async ({ page }) => {
    await login(page);
    await page.goto("/workspace/porto-gentlemen/hours");
    const fields = page.locator(".time-range input");
    await expect(fields.first()).toBeVisible();
    for (const width of [320, 390, 421, 700, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await fields.evaluateAll((inputs) =>
          inputs.every((input) => {
            const bounds = input.getBoundingClientRect();
            const panel = input.closest(".panel")!.getBoundingClientRect();
            return (
              bounds.left >= panel.left &&
              bounds.right <= panel.right &&
              bounds.right <= innerWidth
            );
          }),
        ),
        String(width),
      ).toBe(true);
    }
  });
});
