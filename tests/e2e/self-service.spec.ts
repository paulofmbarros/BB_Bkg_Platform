import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { shopDate, addDays } from "../../src/modules/bookings/types";

test("a private offer books an empty slot once and opens the guest receipt", async ({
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
  const tenant = "11111111-1111-4111-8111-111111111111";
  const service = "10000000-0000-4000-8000-000000000001";
  const staff = "30000000-0000-4000-8000-000000000001";
  const customer = randomUUID(),
    email = customer + "@example.test";
  const token = randomBytes(32).toString("hex");
  const project = readFileSync("supabase/config.toml", "utf8").match(
    /^project_id = "([a-zA-Z0-9_-]+)"/m,
  )?.[1];
  if (!project || !["localhost", "127.0.0.1"].includes(new URL(url).hostname))
    throw new Error("Local only");
  expect(
    (
      await owner.auth.signInWithPassword({
        email: "owner@porto-gentlemen.example",
        password: "PortoDemo!2026",
      })
    ).error,
  ).toBeNull();
  const args = {
    p_tenant: tenant,
    p_service: service,
    p_staff: staff,
    p_customer: customer,
  };
  let start = "";
  for (let offset = 67; offset < 78 && !start; offset++) {
    const { data } = await owner.rpc("empty_slots", {
      p_tenant: tenant,
      p_service: service,
      p_day: addDays(shopDate(), offset),
    });
    start = data?.find(
      (s: { staff_id: string }) => s.staff_id === staff,
    )?.starts_at;
  }
  expect(start).toBeTruthy();
  const day = shopDate(new Date(start));
  try {
    expect(
      (
        await admin.from("customers").insert({
          id: customer,
          tenant_id: tenant,
          email,
          display_name: "Self-service fixture",
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await owner.rpc("set_customer_marketing_consent", {
          p_tenant: tenant,
          p_customer: customer,
          p_version: 1,
          p_consent: true,
          p_confirmed: true,
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await owner.rpc("create_waitlist_entry", {
          ...args,
          p_earliest: day,
          p_latest: day,
        })
      ).error,
    ).toBeNull();
    const claim = await owner.rpc("claim_recovery_email", {
      ...args,
      p_start: start,
      p_hash: randomBytes(32).toString("hex"),
    });
    expect(claim.error).toBeNull();
    const prepared = await admin.rpc("prepare_booking_offer", {
      p_email: claim.data.id,
      p_recipient: email,
      p_hash: createHash("sha256").update(token).digest("hex"),
    });
    expect(prepared.data).toBe("porto-gentlemen.localhost");
    expect(
      (
        await admin.rpc("finish_recovery_email", {
          p_id: claim.data.id,
          p_state: "accepted",
          p_provider: "fixture",
          p_message: "Test",
        })
      ).error,
    ).toBeNull();
    const link = "http://porto-gentlemen.localhost:3000/offer#" + token;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(link);
    const button = page.getByRole("button", { name: "Confirm appointment" });
    await expect(button).toBeVisible();
    expect(
      (
        await admin
          .from("appointments")
          .select("id")
          .eq("customer_id", customer)
      ).data,
    ).toEqual([]);
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await button.click();
    await expect(
      page.getByRole("heading", { name: "Your time is reserved." }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/manage#[a-f0-9]{64}$/);
    await page.goto(link);
    await expect(page.getByText(/already been booked/)).toBeVisible();
    expect(
      (
        await admin
          .from("appointments")
          .select("starts_at")
          .eq("customer_id", customer)
      ).data,
    ).toEqual([{ starts_at: start }]);
  } finally {
    // Private delivery evidence is intentionally inaccessible through the API.
    execFileSync("docker", [
      "exec",
      "supabase_db_" + project,
      "psql",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `delete from private.recovery_emails where customer_id='${customer}' and tenant_id='${tenant}'`,
    ]);
    for (const table of [
      "appointments",
      "waitlist_entries",
      "customer_consent_events",
      "customers",
    ]) {
      expect(
        (
          await admin
            .from(table)
            .delete()
            .eq(table === "customers" ? "id" : "customer_id", customer)
        ).error,
      ).toBeNull();
    }
  }
});
