import "server-only";

import { z } from "zod";
import { addDays, shopDate, slotSchema } from "@/modules/bookings/types";
import { notFound } from "next/navigation";
import { requireTenant } from "@/modules/tenancy/context";
import {
  customerMatchSchema,
  dashboardSchema,
  recoveryOpportunitySchema,
  recoverySummarySchema,
} from "./model";

export async function getRevenueRecovery(
  slug: string,
  filters: {
    month?: string | string[];
    day?: string | string[];
    service?: string | string[];
  } = {},
) {
  const context = await requireTenant(slug);
  if (
    !context.access.includes("recovery") ||
    context.supportMode ||
    context.role === "staff"
  )
    notFound();

  const today = shopDate();
  const month =
    typeof filters.month === "string" &&
    /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(filters.month)
      ? filters.month
      : today.slice(0, 7);
  const [
    opportunities,
    waitlist,
    customers,
    services,
    staff,
    assignments,
    history,
    dashboard,
    summary,
  ] = await Promise.all([
    context.db
      .from("revenue_recovery_opportunities")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .order("starts_at")
      .order("customer_name"),
    context.db
      .from("waitlist_entries")
      .select(
        "*,customer:customers!waitlist_entries_tenant_id_customer_id_fkey(display_name,email),service:services!waitlist_entries_tenant_id_service_id_fkey(name),preferred_staff:staff_members!waitlist_entries_tenant_id_preferred_staff_id_fkey(display_name)",
      )
      .eq("tenant_id", context.tenant.id)
      .eq("status", "waiting")
      .order("created_at"),
    context.db
      .from("customers")
      .select("id,display_name,email,marketing_consent")
      .eq("tenant_id", context.tenant.id)
      .is("linked_customer_id", null)
      .order("display_name")
      .limit(200),
    context.db
      .from("services")
      .select("id,name,price_minor")
      .eq("tenant_id", context.tenant.id)
      .eq("active", true)
      .order("name"),
    context.db
      .from("staff_members")
      .select("id,display_name")
      .eq("tenant_id", context.tenant.id)
      .eq("active", true)
      .order("display_name"),
    context.db
      .from("staff_services")
      .select("staff_id,service_id")
      .eq("tenant_id", context.tenant.id),
    context.db.rpc("recovery_email_history", { p_tenant: context.tenant.id }),
    context.db.rpc("recovery_dashboard", {
      p_tenant: context.tenant.id,
      p_month: month + "-01",
    }),
    context.db.rpc("revenue_recovery_summary", {
      p_tenant: context.tenant.id,
    }),
  ]);

  for (const result of [
    opportunities,
    waitlist,
    customers,
    services,
    staff,
    assignments,
    history,
    dashboard,
    summary,
  ]) {
    if (result.error)
      throw new Error("Could not load revenue recovery. Please try again.");
  }

  const lastDay = addDays(today, 90);
  const requested = z.iso.date().safeParse(filters.day).data;
  const day =
    requested && requested >= today && requested <= lastDay
      ? requested
      : addDays(today, 1);
  const service =
    services.data!.find((item) => item.id === filters.service) ??
    services.data![0];
  const scan = service
    ? await context.db.rpc("recovery_matches", {
        p_tenant: context.tenant.id,
        p_service: service.id,
        p_day: day,
      })
    : null;
  const slots = slotSchema
    .extend({
      staff_id: z.uuid(),
      released: z.boolean(),
      matches: customerMatchSchema.array(),
    })
    .array()
    .safeParse(scan?.data);

  return {
    ...context,
    dashboard: dashboardSchema.parse(dashboard.data),
    capacity: {
      today,
      lastDay,
      day,
      service,
      slots: slots.data?.filter((slot) => !slot.released),
      released: slots.data?.filter((slot) => slot.released) ?? [],
    },
    opportunities: opportunities.data!.map((row) =>
      recoveryOpportunitySchema.parse(row),
    ),
    waitlist: waitlist.data!.map(({ preferred_staff, ...entry }) => ({
      ...entry,
      preferredStaff: preferred_staff,
    })),
    customers: customers.data!.filter((customer) => customer.marketing_consent),
    services: services.data!,
    staff: staff.data!.map((member) => ({
      ...member,
      serviceIds: assignments
        .data!.filter((assignment) => assignment.staff_id === member.id)
        .map((assignment) => assignment.service_id),
    })),
    history: z
      .object({
        id: z.uuid(),
        display_name: z.string(),
        service: z.string(),
        starts_at: z.string(),
        created_at: z.string(),
        booked: z.boolean(),
        state: z.enum(["accepted", "failed", "pending", "unknown"]),
      })
      .array()
      .parse(history.data),
    summary: recoverySummarySchema.parse(summary.data),
  };
}
