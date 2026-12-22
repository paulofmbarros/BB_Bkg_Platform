import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";

// Relative dates keep the two customers in their intended segments on long-lived demo databases.
const tenant = "11111111-1111-4111-8111-111111111111";
const ids = [crypto.randomUUID(), crypto.randomUUID()];
const label = "Segment " + ids[0].slice(0, 8);
function client() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}
test.beforeEach(async () => {
  const db = client();
  const customers = ids.map((id, i) => ({
    id,
    tenant_id: tenant,
    display_name: label + " " + i,
    email: id + "@test.example",
  }));
  expect((await db.from("customers").insert(customers)).error).toBeNull();
  const visits = ids.map((customer_id, i) => {
    const start = new Date();
    start.setUTCDate(start.getUTCDate() - (i ? 150 : 75));
    start.setUTCHours(3, 0, 0, 0);
    return {
      customer_id,
      tenant_id: tenant,
      location_id: "11111111-1111-4111-8111-111111111112",
      service_id: "10000000-0000-4000-8000-000000000001",
      staff_id: "30000000-0000-4000-8000-000000000001",
      service_name: "Signature cut",
      price_minor: 2800,
      starts_at: start.toISOString(),
      ends_at: new Date(+start + 45 * 60000).toISOString(),
      blocked_until: new Date(+start + 50 * 60000).toISOString(),
      status: "completed",
    };
  });
  expect((await db.from("appointments").insert(visits)).error).toBeNull();
});
test.afterEach(async () => {
  const db = client();
  const visits = await db.from("appointments").delete().in("customer_id", ids);
  const customers = await db.from("customers").delete().in("id", ids);
  expect(visits.error).toBeNull();
  expect(customers.error).toBeNull();
});
test("owner filters segments and reads the explanation and rules", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("owner@porto-gentlemen.example");
  await page.getByLabel("Password", { exact: true }).fill("PortoDemo!2026");
  await page.getByRole("button", { name: "Sign in to your workspace" }).click();
  await expect(page).toHaveURL("/workspace/porto-gentlemen");
  await page.goto("/workspace/porto-gentlemen/customers");
  const nav = page.getByRole("navigation", { name: "Customer segments" });
  await nav.getByRole("link", { name: /^At risk/ }).click();
  await expect(page).toHaveURL(/segment=at_risk/);
  const card = page.locator(".customer-row").filter({ hasText: label + " 0" });
  await expect(card).toBeVisible();
  await card.click();
  await expect(
    page.getByRole("heading", { name: "Why this segment?" }),
  ).toBeVisible();
  await expect(page.locator(".segment-explanation")).toContainText(
    "threshold is 60 days",
  );
  await expect(
    page.getByRole("heading", { name: "Retention health" }),
  ).toBeVisible();
  await expect(page.locator(".retention-health")).toContainText(
    "recorded visits and fixed rules",
  );
  await expect(
    page.getByRole("button", { name: "Record email opt-in" }),
  ).toBeVisible();
  await page.getByText("How customer segments work", { exact: true }).click();
  await expect(page.locator(".segment-rules")).toContainText("120 days");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: "test-results/customer-segments.png",
    fullPage: true,
  });
  await page.goto(
    "/workspace/porto-gentlemen/customers?segment=inactive&q=" + ids[1],
  );
  await expect(page.locator(".customer-row")).toHaveCount(1);
  await expect(page.locator(".customer-row")).toContainText(label + " 1");
});
