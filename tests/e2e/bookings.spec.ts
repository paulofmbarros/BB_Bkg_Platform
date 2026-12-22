import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import AxeBuilder from "@axe-core/playwright";
import { addDays, shopDate } from "../../src/modules/bookings/types";
const origin = "http://porto-gentlemen.localhost:3000";
const A = "11111111-1111-4111-8111-111111111111";
function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
test("guest books on mobile, owner reschedules, guest cancels, and links stay private", async ({
  page,
}) => {
  const email = `browser-booking-${Date.now()}@test.example`,
    name = "Synthetic browser guest";
  const db = admin();
  let id = "",
    customer = "";
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(
      `${origin}/book?service=10000000-0000-4000-8000-000000000001`,
    );
    await expect(
      page.getByRole("heading", { name: "Book your next visit." }),
    ).toBeVisible();
    let day = "";
    for (let i = 2; i < 9; i++) {
      day = addDays(shopDate(), i);
      await page.getByLabel("Date", { exact: true }).fill(day);
      await expect(page.getByText("Finding available times…")).toHaveCount(0);
      if (await page.locator(".time-slot").count()) break;
    }
    await expect(page.locator(".time-slot").first()).toBeVisible();
    await page.locator(".time-slot").first().click();
    const recap = page.locator(".booking-summary");
    await expect(recap).toContainText("45 min");
    await expect(recap).toContainText(
      await page.locator("select option:checked").last().innerText(),
    );
    await expect(recap).toContainText("€28");
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Email address").fill(email);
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
      path: "test-results/booking-mobile.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Confirm appointment", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Your time is reserved." }),
    ).toBeVisible();
    const privateUrl = page.url();
    expect(privateUrl).toMatch(/\/manage#[a-f0-9]{64}$/);
    const token = privateUrl.split("#")[1];
    const guest = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false } },
    );
    const result = await guest.rpc("manage_booking", {
      p_host: "porto-gentlemen.localhost",
      p_token: token,
    });
    expect(result.error).toBeNull();
    id = result.data.id;
    const row = await db
      .from("appointments")
      .select("customer_id")
      .eq("id", id)
      .single();
    customer = row.data!.customer_id;
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Your time is reserved." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Choose another time" }).click();
    const picker = page.getByLabel("Date", { exact: true });
    await expect(picker).toHaveValue(day);
    await picker.fill(addDays(day, 7));
    await page.locator(".time-slot").first().click();
    await expect(page.locator(".visit-review")).toContainText(
      "The appointment date will change.",
    );
    await expect(page.locator(".visit-review")).toContainText(
      "Proposed appointment",
    );
    await page.getByRole("button", { name: "Choose another time" }).click();
    await page.getByRole("button", { name: "Choose another time" }).click();
    await expect(picker).toHaveValue(day);
    await expect(
      page.getByRole("button", { name: "Confirm new time" }),
    ).toBeDisabled();
    await page.goto("http://127.0.0.1:3000/login");
    await page
      .getByLabel("Email address")
      .fill("owner@porto-gentlemen.example");
    await page.getByLabel("Password", { exact: true }).fill("PortoDemo!2026");
    await page
      .getByRole("button", { name: "Sign in to your workspace" })
      .click();
    await expect(page).toHaveURL(
      "http://127.0.0.1:3000/workspace/porto-gentlemen",
    );
    await page.goto(
      `http://127.0.0.1:3000/workspace/porto-gentlemen/calendar?day=${day}`,
    );
    const card = page.locator(".appointment-card").filter({ hasText: name });
    await expect(card).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 1000 });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: "test-results/calendar-desktop.png",
      fullPage: true,
    });
    await card.getByRole("button", { name: "Reschedule", exact: true }).click();
    await expect(card.getByLabel("Date", { exact: true })).toHaveValue(day);
    await expect(card.locator(".time-slot").first()).toBeVisible();
    await card.locator(".time-slot").first().click();
    await expect(card.locator(".visit-review")).toContainText(
      "Current appointment",
    );
    await expect(card.locator(".visit-review")).not.toContainText(
      "date will change",
    );
    await card.getByRole("button", { name: "Save new time" }).click();
    await expect(card.getByRole("status")).toHaveText("Appointment updated.");
    const moved = await db
      .from("appointments")
      .select("version,starts_at")
      .eq("id", id)
      .single();
    expect(moved.data!.version).toBe(2);
    await page.goto(privateUrl);
    await expect(
      page.getByRole("heading", { name: "Your time is reserved." }),
    ).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await page
      .getByRole("button", { name: "Cancel appointment", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Your appointment is cancelled." }),
    ).toBeVisible();
    expect(
      (await db.from("appointments").select("status").eq("id", id).single())
        .data!.status,
    ).toBe("cancelled");
    await page.goto(privateUrl.replace("porto-gentlemen", "atelier-lisboa"));
    await expect(
      page.getByRole("alert").filter({ hasText: "Booking not found" }),
    ).toBeVisible();
  } finally {
    if (!customer) {
      const found = await db
        .from("customers")
        .select("id")
        .eq("email", email)
        .maybeSingle();
      customer = found.data?.id ?? "";
    }
    if (customer)
      await db.from("appointments").delete().eq("customer_id", customer);
    else if (id) await db.from("appointments").delete().eq("id", id);
    if (customer) await db.from("customers").delete().eq("id", customer);
  }
});
test("public API rejects foreign origins, unknown domains, and private workspace access", async ({
  request,
}) => {
  const forged = await request.post(`${origin}/api/booking`, {
    headers: { origin: "https://attacker.example" },
    data: { action: "view", token: "a".repeat(64) },
  });
  expect(forged.status()).toBe(403);
  const workspace = await request.get(
    `${origin}/workspace/porto-gentlemen/calendar`,
  );
  expect(workspace.status()).toBe(404);
  const unknown = await request.get("http://unknown.localhost:3000/book");
  expect(await unknown.text()).toContain("This page isn’t available.");
  const privateRows = await admin()
    .from("appointments")
    .select("id")
    .eq("tenant_id", A);
  expect(privateRows.error).toBeNull();
});

test("closed dates offer a real next date without losing booking details", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    origin + "/book?service=10000000-0000-4000-8000-000000000001",
  );
  const date = page.getByLabel("Date", { exact: true });
  const today = shopDate();
  const sunday = addDays(today, 7 - new Date(today + "T12:00Z").getUTCDay());
  await page.getByLabel("Your name").fill("Synthetic Guest");
  await page.getByLabel("Email address").fill("slot@example.test");
  await date.fill(sunday);
  await expect(
    page.getByText("The shop is closed on this weekday."),
  ).toBeVisible();
  await page.getByRole("button", { name: /Show next date/ }).click();
  await expect(date).not.toHaveValue(sunday);
  await expect(page.locator(".time-slot").first()).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("Synthetic Guest");
  await expect(page.getByLabel("Email address")).toHaveValue(
    "slot@example.test",
  );
  await expect(
    page.getByRole("button", { name: "Confirm appointment" }),
  ).toBeDisabled();
});

test("same-day barber alternative preserves details and clears the old time", async ({
  page,
}) => {
  const today = shopDate();
  const day = addDays(today, 9 - new Date(today + "T12:00Z").getUTCDay());
  let unavailable = "";
  await page.route("**/api/booking?*", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("day") === day && params.get("staff") === unavailable)
      return route.fulfill({ json: [] });
    return route.continue();
  });
  await page.goto(
    origin + "/book?service=10000000-0000-4000-8000-000000000001",
  );
  const barber = page.getByRole("combobox", { name: "Barber", exact: true });
  unavailable = await barber.inputValue();
  const picker = page.getByLabel("Date", { exact: true });
  await picker.fill(addDays(day, 1));
  await page.locator(".time-slot").first().click();
  await page.getByLabel("Your name").fill("Test Guest");
  await picker.fill(day);
  await page.getByRole("button", { name: /Show times for/ }).click();
  await expect(barber).not.toHaveValue(unavailable);
  await expect(picker).toHaveValue(day);
  await expect(page.getByLabel("Your name")).toHaveValue("Test Guest");
  await expect(
    page.getByRole("button", { name: "Confirm appointment" }),
  ).toBeDisabled();
  await page.locator(".time-slot").first().click();
  await expect(page.locator(".booking-summary")).toContainText(
    await page.locator("select option:checked").last().innerText(),
  );
});

test("any available barber assigns a real barber and clears stale times", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const day = addDays(
    shopDate(),
    8 - new Date(shopDate() + "T12:00Z").getUTCDay() + 1,
  );
  await page.goto(
    origin + "/book?service=10000000-0000-4000-8000-000000000001&day=" + day,
  );
  const barber = page.getByRole("combobox", { name: "Barber", exact: true });
  await barber.selectOption("any");
  const time = page.locator(".time-slot").first();
  await expect(time.locator("small")).toBeVisible();
  const name = await time.locator("small").innerText();
  await time.click();
  await expect(page.locator(".booking-summary")).toContainText(name);
  await barber.selectOption({ index: 1 });
  await expect(
    page.getByRole("button", { name: "Confirm appointment" }),
  ).toBeDisabled();
});
