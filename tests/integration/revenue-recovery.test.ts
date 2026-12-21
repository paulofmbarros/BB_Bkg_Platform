import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { customerMatchSchema } from "../../src/modules/revenue-recovery/model";
import { addDays, shopDate } from "../../src/modules/bookings/types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const tenant = "11111111-1111-4111-8111-111111111111";
const service = "10000000-0000-4000-8000-000000000001";
const staffId = "30000000-0000-4000-8000-000000000001";
const targetCustomer = crypto.randomUUID();
const sourceCustomer = crypto.randomUUID();
const appointments: string[] = [];
let waitlist = "";
let recoveryAction = "";

const client = (publishableKey = key) =>
  createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

let admin: SupabaseClient;
let owner: SupabaseClient;
let staff: SupabaseClient;
let other: SupabaseClient;
let start = "";
let serviceRow: { price_minor: number; duration_minutes: number };

type EmptySlot = { staff_id: string; starts_at: string; blocked_until: string };
async function emptySlots(day: string) {
  const { data, error } = await owner.rpc("empty_slots", {
    p_tenant: tenant,
    p_service: service,
    p_day: day,
  });
  expect(error).toBeNull();
  return (data as EmptySlot[]).filter((slot) => slot.staff_id === staffId);
}

beforeAll(async () => {
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname))
    throw new Error("Local only");
  admin = client(process.env.SUPABASE_SERVICE_ROLE_KEY!);
  owner = client();
  staff = client();
  other = client();
  for (const [db, email, password] of [
    [owner, "owner@porto-gentlemen.example", "PortoDemo!2026"],
    [staff, "staff@porto-gentlemen.example", "StaffDemo!2026"],
    [other, "owner@atelier-lisboa.example", "LisboaDemo!2026"],
  ] as const)
    expect(
      (await db.auth.signInWithPassword({ email, password })).error,
    ).toBeNull();

  expect(
    (
      await admin.from("customers").insert([
        {
          id: targetCustomer,
          tenant_id: tenant,
          display_name: "Recovery waitlist fixture",
          email: `recovery-target-${targetCustomer}@test.example`,
        },
        {
          id: sourceCustomer,
          tenant_id: tenant,
          display_name: "Recovery cancellation fixture",
          email: `recovery-source-${sourceCustomer}@test.example`,
        },
      ])
    ).error,
  ).toBeNull();

  expect(
    (
      await owner.rpc("set_customer_marketing_consent", {
        p_tenant: tenant,
        p_customer: targetCustomer,
        p_version: 1,
        p_consent: true,
        p_confirmed: true,
      })
    ).error,
  ).toBeNull();

  serviceRow = (
    await owner
      .from("services")
      .select("price_minor,duration_minutes")
      .eq("id", service)
      .single()
  ).data!;
  for (let day = 30; day < 40; day++) {
    const slots = await emptySlots(addDays(shopDate(), day));
    if (slots.length > 1) {
      start = slots.at(-1)!.starts_at;
      break;
    }
  }
  expect(start).not.toBe("");

  const source = await owner.rpc("rebook_customer", {
    p_tenant: tenant,
    p_customer: sourceCustomer,
    p_customer_version: 1,
    p_service: service,
    p_staff: staffId,
    p_start: start,
    p_price: serviceRow.price_minor,
    p_duration: serviceRow.duration_minutes,
    p_request: crypto.randomUUID(),
  });
  expect(source.error).toBeNull();
  appointments.push(source.data!);
  expect(
    (await emptySlots(shopDate(new Date(start)))).some(
      (slot) => slot.starts_at === start,
    ),
  ).toBe(false);
  expect(
    (
      await owner.rpc("owner_booking_change", {
        p_tenant: tenant,
        p_id: source.data!,
        p_version: 1,
        p_action: "cancel",
      })
    ).error,
  ).toBeNull();
});

afterAll(async () => {
  if (recoveryAction)
    await admin
      .from("waitlist_recovery_actions")
      .delete()
      .eq("id", recoveryAction);
  if (waitlist)
    await admin.from("waitlist_entries").delete().eq("id", waitlist);
  await admin.from("appointments").delete().in("id", appointments);
  await admin
    .from("customer_consent_events")
    .delete()
    .in("customer_id", [targetCustomer, sourceCustomer]);
  await admin
    .from("customers")
    .delete()
    .in("id", [targetCustomer, sourceCustomer]);
});

it("separates released time from bookable, non-overlapping capacity", async () => {
  const day = shopDate(new Date(start));
  const args = { p_tenant: tenant, p_service: service, p_day: day };
  for (const db of [staff, other, client()])
    expect((await db.rpc("empty_slots", args)).error?.code).toBe("42501");
  const { data: available, error } = await owner.rpc("owner_booking_slots", {
    ...args,
    p_staff: staffId,
  });
  expect(error).toBeNull();
  const starts = available.map((slot: { starts_at: string }) => slot.starts_at);
  expect(starts).toContain(start);
  const detected = await emptySlots(day);
  expect(detected.map((slot) => slot.starts_at)).not.toContain(start);
  for (const [index, slot] of detected.entries()) {
    expect(starts).toContain(slot.starts_at);
    if (index)
      expect(Date.parse(slot.starts_at)).toBeGreaterThanOrEqual(
        Date.parse(detected[index - 1].blocked_until),
      );
  }
  expect(await emptySlots(addDays(shopDate(), 91))).toEqual([]);
});

const matchingArgs = () => ({
  p_tenant: tenant,
  p_service: service,
  p_day: shopDate(new Date(start)),
});
async function rankedSlots() {
  const { data, error } = await owner.rpc("recovery_matches", matchingArgs());
  expect(error).toBeNull();
  return (data as (EmptySlot & { released: boolean; matches: unknown })[])
    .filter((slot) => slot.staff_id === staffId)
    .map((slot) => ({
      ...slot,
      matches: customerMatchSchema.array().parse(slot.matches),
    }));
}

it("limits recommendations to managers and ranks returning customers on both kinds of opening", async () => {
  for (const db of [client(), staff, other])
    expect((await db.rpc("recovery_matches", matchingArgs())).error?.code).toBe(
      "42501",
    );
  const { p_day: day } = matchingArgs();
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const visits = ids.map((id, index) => {
    const at = new Date(addDays(day, -84 - index * 28) + "T05:00:00Z");
    const end = new Date(+at + 30 * 60000).toISOString();
    return {
      id,
      tenant_id: tenant,
      customer_id: targetCustomer,
      location_id: "11111111-1111-4111-8111-111111111112",
      service_id: service,
      staff_id: staffId,
      service_name: "Matching fixture",
      price_minor: 2800,
      starts_at: at.toISOString(),
      ends_at: end,
      blocked_until: end,
      status: "completed",
    };
  });
  expect((await admin.from("appointments").insert(visits)).error).toBeNull();
  appointments.push(...ids);
  try {
    const slots = await rankedSlots();
    for (const released of [false, true]) {
      const slot = slots.find((item) => item.released === released);
      expect(slot?.matches.find((m) => m.id === targetCustomer)).toMatchObject({
        score: 40,
        cadence: 28,
        elapsed: 84,
        usual_day: true,
        usual_time: false,
        usual_service: true,
        usual_staff: true,
        due: true,
        requested: false,
      });
    }
    const setConsent = async (consent: boolean) => {
      const result = await owner.rpc("set_customer_marketing_consent", {
        p_tenant: tenant,
        p_customer: sourceCustomer,
        p_version: consent ? 1 : 2,
        p_consent: consent,
        p_confirmed: true,
      });
      expect(result.error).toBeNull();
    };
    await setConsent(true);
    const request = await owner.rpc("create_waitlist_entry", {
      p_tenant: tenant,
      p_customer: sourceCustomer,
      p_service: service,
      p_staff: staffId,
      p_earliest: day,
      p_latest: day,
    });
    expect(request.error).toBeNull();
    try {
      const ranked = await rankedSlots();
      expect(
        ranked
          .find((slot) => !slot.released)
          ?.matches.slice(0, 2)
          .map((m) => m.id),
      ).toEqual([sourceCustomer, targetCustomer]);
      expect(
        ranked
          .find((slot) => slot.released)
          ?.matches.some((m) => m.id === sourceCustomer),
      ).toBe(false);
    } finally {
      await admin.from("waitlist_entries").delete().eq("id", request.data!);
      await setConsent(false);
    }
    const upcoming = await owner.rpc("rebook_customer", {
      p_tenant: tenant,
      p_customer: targetCustomer,
      p_customer_version: 2,
      p_service: service,
      p_staff: staffId,
      p_start: slots.find((slot) => !slot.released)!.starts_at,
      p_price: serviceRow.price_minor,
      p_duration: serviceRow.duration_minutes,
      p_request: crypto.randomUUID(),
    });
    expect(upcoming.error).toBeNull();
    appointments.push(upcoming.data!);
    expect(
      (await rankedSlots())
        .find((slot) => slot.released)
        ?.matches.map((m) => m.id),
    ).not.toContain(targetCustomer);
    expect(
      (await admin.from("appointments").delete().eq("id", upcoming.data!))
        .error,
    ).toBeNull();
    for (const consent of [false, true]) {
      expect(
        (
          await owner.rpc("set_customer_marketing_consent", {
            p_tenant: tenant,
            p_customer: targetCustomer,
            p_version: consent ? 3 : 2,
            p_consent: consent,
            p_confirmed: true,
          })
        ).error,
      ).toBeNull();
      expect(
        (await rankedSlots()).some((slot) =>
          slot.matches.some((m) => m.id === targetCustomer),
        ),
      ).toBe(consent);
    }
  } finally {
    await admin.from("appointments").delete().in("id", ids);
  }
});

it("matches a cancelled slot and attributes an exact-slot recovery booking", async () => {
  const day = shopDate(new Date(start));
  const created = await owner.rpc("create_waitlist_entry", {
    p_tenant: tenant,
    p_customer: targetCustomer,
    p_service: service,
    p_staff: staffId,
    p_earliest: day,
    p_latest: day,
  });
  expect(created.error).toBeNull();
  waitlist = created.data!;
  const slots = await rankedSlots();
  expect(slots.find((slot) => slot.released)?.matches[0]).toMatchObject({
    id: targetCustomer,
    score: 55,
    requested: true,
    preferred: true,
    cadence: null,
  });
  expect(slots.find((slot) => !slot.released)?.matches[0].id).toBe(
    targetCustomer,
  );

  const match = await owner
    .from("revenue_recovery_opportunities")
    .select("*")
    .eq("waitlist_entry_id", waitlist)
    .single();
  expect(match.error).toBeNull();
  expect(match.data).toMatchObject({
    customer_id: targetCustomer,
    service_id: service,
    staff_id: staffId,
    starts_at: start,
    match_reason: "Service, preferred team member and date window match",
  });

  for (const db of [staff, other]) {
    expect(
      (
        await db
          .from("revenue_recovery_opportunities")
          .select("waitlist_entry_id")
          .eq("waitlist_entry_id", waitlist)
      ).data,
    ).toEqual([]);
    expect(
      (
        await db.rpc("record_waitlist_recovery_contact", {
          p_tenant: tenant,
          p_entry: waitlist,
          p_source: appointments[0],
          p_message: "Unauthorized recovery contact",
          p_confirmed: true,
        })
      ).error,
    ).not.toBeNull();
  }

  const contacted = await owner.rpc("record_waitlist_recovery_contact", {
    p_tenant: tenant,
    p_entry: waitlist,
    p_source: appointments[0],
    p_message: "A consented cancellation recovery message sent outside Noma.",
    p_confirmed: true,
  });
  expect(contacted.error).toBeNull();
  recoveryAction = contacted.data!;

  const request = crypto.randomUUID();
  const recovered = await owner.rpc("book_waitlist_recovery", {
    p_tenant: tenant,
    p_action: recoveryAction,
    p_request: request,
  });
  expect(recovered.error).toBeNull();
  appointments.push(recovered.data!);
  const repeated = await owner.rpc("book_waitlist_recovery", {
    p_tenant: tenant,
    p_action: recoveryAction,
    p_request: request,
  });
  expect(repeated.error).toBeNull();
  expect(repeated.data).toBe(recovered.data);

  expect(
    (
      await owner
        .from("appointments")
        .select("customer_id,starts_at,status")
        .eq("id", recovered.data!)
        .single()
    ).data,
  ).toEqual({
    customer_id: targetCustomer,
    starts_at: start,
    status: "confirmed",
  });
  expect(
    (
      await owner
        .from("waitlist_entries")
        .select("status,closed_at")
        .eq("id", waitlist)
        .single()
    ).data,
  ).toMatchObject({ status: "booked" });
  expect(
    (await owner.rpc("revenue_recovery_summary", { p_tenant: tenant })).data,
  ).toMatchObject({
    bookings_attributed: 1,
    booked_service_value_minor: serviceRow.price_minor,
    completed_recovered_value_minor: 0,
  });
});

it("requires current consent before creating a waitlist request", async () => {
  expect(
    (
      await owner.rpc("create_waitlist_entry", {
        p_tenant: tenant,
        p_customer: sourceCustomer,
        p_service: service,
        p_staff: null as unknown as string,
        p_earliest: addDays(shopDate(), 1),
        p_latest: addDays(shopDate(), 2),
      })
    ).error?.message,
  ).toContain("consent");
});
