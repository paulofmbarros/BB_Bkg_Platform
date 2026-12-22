import { expect, test } from "@playwright/test";

test("stale login actions refresh once without resubmitting credentials", async ({
  page,
}) => {
  let submissions = 0;
  await page.route("**/login*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    submissions++;
    await route.fulfill({
      status: 404,
      headers: { "x-nextjs-action-not-found": "1" },
      body: "Server action not found.",
    });
  });
  await page.goto("/login");
  if (process.env.APP_DEPLOYMENT_ID) {
    const script = await page
      .locator('script[src*="/_next/static/"]')
      .first()
      .getAttribute("src");
    expect(new URL(script!, page.url()).searchParams.get("dpl")).toBe(
      process.env.APP_DEPLOYMENT_ID,
    );
  }
  async function submit() {
    await page.getByLabel("Email address").fill("stale@example.com");
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-test-password");
    await page
      .getByRole("button", { name: "Sign in to your workspace" })
      .click();
  }
  await submit();
  await expect(page).toHaveURL("/login?updated=1");
  await expect(page.getByRole("status")).toContainText("Please sign in again");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  expect(submissions).toBe(1);
  await submit();
  await expect(page.getByRole("button", { name: "Reload page" })).toBeVisible();
  expect(submissions).toBe(2);
});
