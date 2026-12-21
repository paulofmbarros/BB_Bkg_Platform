import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { addDays, shopDate } from "../../src/modules/bookings/types";

test("demo managers can preview matched offers without sending", async ({
  page,
}) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const owner = createClient(
    url,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false } },
  );
  const email = "owner@porto-gentlemen.example";
  const password = "PortoDemo!2026";
  const tenant = "11111111-1111-4111-8111-111111111111";
  const service = "10000000-0000-4000-8000-000000000001";
  const staff = "30000000-0000-4000-8000-000000000001";
  const id = crypto.randomUUID();
  expect(
    (await owner.auth.signInWithPassword({ email, password })).error,
  ).toBeNull();
  let day = "";
  for (let offset = 55; offset < 65; offset++) {
    const candidate = addDays(shopDate(), offset);
    const { data } = await owner.rpc("empty_slots", {
      p_tenant: tenant,
      p_service: service,
      p_day: candidate,
    });
    if (data?.some((slot: { staff_id: string }) => slot.staff_id === staff)) {
      day = candidate;
      break;
    }
  }
  expect(day).not.toBe("");
  expect(
    (
      await admin.from("customers").insert({
        id,
        tenant_id: tenant,
        display_name: "Offer preview fixture",
        email: id + "@example.test",
      })
    ).error,
  ).toBeNull();
  try {
    expect(
      (
        await owner.rpc("set_customer_marketing_consent", {
          p_tenant: tenant,
          p_customer: id,
          p_version: 1,
          p_consent: true,
          p_confirmed: true,
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await owner.rpc("create_waitlist_entry", {
          p_tenant: tenant,
          p_customer: id,
          p_staff: staff,
          p_service: service,
          p_earliest: day,
          p_latest: day,
        })
      ).error,
    ).toBeNull();
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Sign in to your workspace" })
      .click();
    await expect(page).toHaveURL("/workspace/porto-gentlemen");
    await page.goto(
      "/workspace/porto-gentlemen/revenue-recovery?service=" +
        service +
        "&day=" +
        day,
    );
    const match = page
      .locator(".customer-matches")
      .filter({ hasText: "Offer preview fixture" })
      .first();
    await match.locator("summary").click();
    await match
      .locator("ol > li")
      .filter({ hasText: "Offer preview fixture" })
      .getByRole("button", { name: "Preview email" })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Preview only.");
    await expect(
      dialog.getByRole("button", { name: "Send offer" }),
    ).toHaveCount(0);
  } finally {
    await admin.from("waitlist_entries").delete().eq("customer_id", id);
    await admin.from("customer_consent_events").delete().eq("customer_id", id);
    await admin.from("customers").delete().eq("id", id);
  }
});
test("unsubscribe requires a POST and handles unknown tokens privately", async ({
  page,
}) => {
  await page.goto("/unsubscribe?lang=pt&token=" + "a".repeat(64));
  await page.getByRole("button", { name: "Cancelar subscrição" }).click();
  await expect(page.getByRole("heading")).toHaveText("Pedido processado.");
  expect((await page.request.post("/unsubscribe?token=invalid")).status()).toBe(
    400,
  );
});
