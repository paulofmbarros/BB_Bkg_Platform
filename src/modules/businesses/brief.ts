import { z } from "zod";
import type { DailySignals } from "./daily-actions";
import "server-only";
import { addDays, shopDate } from "@/modules/bookings/types";
import type { Business } from "@/modules/businesses/queries";
import {
  summarizeBusinessDay,
  type BriefAppointment,
} from "@/modules/businesses/brief-model";

export async function getBusinessBrief(business: Business, now = new Date()) {
  const day = shopDate(now);
  const appointmentsQuery = business.supportMode
    ? business.db
        .from("appointments")
        .select(
          "id,customer_id,starts_at,ends_at,service_name,price_minor,status,staff_members(display_name)",
        )
    : business.db
        .from("appointments")
        .select(
          "id,customer_id,starts_at,ends_at,service_name,price_minor,status,customers(display_name),staff_members(display_name)",
        );
  const [appointments, outstanding] = await Promise.all([
    appointmentsQuery
      .eq("tenant_id", business.tenant.id)
      .gte("starts_at", `${addDays(day, -1)}T23:00:00Z`)
      .lt("starts_at", `${addDays(day, 1)}T00:00:00Z`)
      .order("starts_at"),
    business.db
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", business.tenant.id)
      .eq("status", "confirmed")
      .lte("ends_at", now.toISOString()),
  ]);
  if (appointments.error || outstanding.error)
    throw new Error("Could not load today's business brief.");

  return summarizeBusinessDay(
    (appointments.data ?? []) as BriefAppointment[],
    outstanding.count ?? 0,
    now,
  );
}

export async function getDailySignals(
  b: Business,
  now = new Date(),
): Promise<DailySignals | null> {
  if (b.supportMode || b.role === "staff") return null;
  const start = now.toISOString();
  const until = new Date(now.getTime() + 24 * 3600000).toISOString();
  const protection = () =>
    b.db
      .from("revenue_protection_appointments")
      .select(
        "appointment_id,starts_at,service_name,deposit_state,reminder_state,deposit_required_minor,deposit_paid_minor,deposit_refunded_minor",
      )
      .eq("tenant_id", b.tenant.id)
      .order("starts_at")
      .order("appointment_id")
      .limit(1);
  const [visit, release, outcome, refund] = await Promise.all([
    protection()
      .eq("appointment_status", "confirmed")
      .gt("starts_at", start)
      .lte("starts_at", until)
      .or("deposit_state.eq.pending,reminder_state.eq.due")
      .maybeSingle(),
    b.db
      .from("revenue_recovery_opportunities")
      .select(
        "source_appointment_id,waitlist_entry_id,starts_at,service_name,price_minor",
      )
      .eq("tenant_id", b.tenant.id)
      .is("contacted_at", null)
      .lte("starts_at", until)
      .order("starts_at")
      .order("waitlist_entry_id")
      .limit(1)
      .maybeSingle(),
    b.db
      .from("appointments")
      .select("id,starts_at,service_name")
      .eq("tenant_id", b.tenant.id)
      .eq("status", "confirmed")
      .lte("ends_at", start)
      .order("starts_at")
      .order("id")
      .limit(1)
      .maybeSingle(),
    protection().eq("deposit_state", "refund_due").maybeSingle(),
  ]);
  const base = z.object({ starts_at: z.string(), service_name: z.string() });
  const protectedVisit = base
    .extend({
      appointment_id: z.uuid(),
      deposit_state: z.string(),
      reminder_state: z.string(),
      deposit_required_minor: z.number(),
      deposit_paid_minor: z.number(),
      deposit_refunded_minor: z.number(),
    })
    .nullable();
  const match = base
    .extend({
      source_appointment_id: z.uuid(),
      waitlist_entry_id: z.uuid(),
      price_minor: z.number(),
    })
    .nullable();
  return {
    protection: b.access.includes("protection")
      ? protectedVisit.parse(visit.data)
      : null,
    refund: protectedVisit.parse(refund.data),
    release: b.access.includes("recovery") ? match.parse(release.data) : null,
    outcome: outcome.data,
    incomplete: [visit, release, outcome, refund].some((r) => r.error),
  };
}
