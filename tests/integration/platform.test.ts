import Stripe from "stripe";
import { vi } from "vitest";
import { createHmac } from "node:crypto";
import { POST } from "../../src/app/api/stripe/subscription/route";
import { sync } from "../../src/modules/billing/provider";
import { enrollTestFactor } from "../local-mfa";
let cleanup: (() => Promise<void>) | undefined;
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const client = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
let admin: SupabaseClient,
  owner: SupabaseClient,
  other: SupabaseClient,
  anonymous: SupabaseClient;
let id: string, inviteId: string, ownerId: string, adminId: string;
const slug = `platform-test-${Date.now()}`;
function sql(query: string) {
  const project = readFileSync("supabase/config.toml", "utf8").match(
    /^project_id = "([a-zA-Z0-9_-]+)"/m,
  )![1];
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      `supabase_db_${project}`,
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-t",
      "-A",
    ],
    { input: query, encoding: "utf8" },
  );
}
beforeAll(async () => {
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname))
    throw new Error("Local tests only");
  [admin, owner, other, anonymous] = [client(), client(), client(), client()];
  const a = await admin.auth.signInWithPassword({
    email: "platform@barbershop-os.example",
    password: "PlatformDemo!2026",
  });
  const o = await owner.auth.signInWithPassword({
    email: "owner@porto-gentlemen.example",
    password: "PortoDemo!2026",
  });
  const b = await other.auth.signInWithPassword({
    email: "owner@atelier-lisboa.example",
    password: "LisboaDemo!2026",
  });
  for (const result of [a, o, b]) expect(result.error).toBeNull();
  ownerId = o.data.user!.id;
  adminId = a.data.user!.id;
  expect((await admin.rpc("platform_mfa_required")).data).toBe(true);
  expect((await admin.rpc("is_platform_admin")).data).toBe(false);
  expect((await admin.rpc("platform_clients")).error?.code).toBe("42501");
  cleanup = await enrollTestFactor(admin);
  expect((await admin.rpc("is_platform_admin")).data).toBe(true);
  expect((await admin.rpc("platform_mfa_required")).data).toBe(false);
});
afterAll(async () => {
  await cleanup?.();
  if (!id) return;
  sql(`begin;
    delete from public.platform_invitations where tenant_id='${id}';
    delete from public.tenant_memberships where tenant_id='${id}';
    delete from public.tenant_domains where tenant_id='${id}';
    delete from public.business_hours where tenant_id='${id}';
    delete from public.locations where tenant_id='${id}';
    delete from public.tenant_branding where tenant_id='${id}';
    delete from public.feature_entitlements where tenant_id='${id}';
    delete from public.revenue_protection_policies where tenant_id='${id}';
    delete from public.audit_events where tenant_id='${id}';
    alter table public.tenants disable trigger audit_changes;
    delete from public.tenants where id='${id}';
    alter table public.tenants enable trigger audit_changes; commit;`);
});
describe("Platform administration", () => {
  it("denies platform discovery, provisioning and delivery claims to ordinary users", async () => {
    for (const db of [owner, other, anonymous]) {
      expect((await db.rpc("platform_clients")).error).toBeTruthy();
      expect(
        (
          await db.rpc("platform_mutate", {
            p_action: "create",
            p_tenant: null,
            p_payload: {
              name: "Unauthorized",
              slug: "unauthorized",
              email: "test@example.com",
            },
          })
        ).error,
      ).toBeTruthy();
      expect(
        (
          await db.rpc("claim_platform_invitation", {
            p_id: crypto.randomUUID(),
            p_actor: adminId,
          })
        ).error,
      ).toBeTruthy();
    }
    expect((await owner.rpc("is_platform_admin")).data).toBe(false);
    expect((await owner.from("platform_invitations").select("*")).data).toEqual(
      [],
    );
  });
  it("creates a complete isolated workspace and rejects duplicates atomically", async () => {
    const input = {
      p_action: "create",
      p_tenant: null,
      p_payload: {
        name: "Platform test",
        slug,
        email: "owner@porto-gentlemen.example",
        address: "Test address",
        phone: "",
      },
    };
    const created = await admin.rpc("platform_mutate", input);
    expect(created.error).toBeNull();
    id = created.data;
    expect((await admin.rpc("platform_mutate", input)).error?.code).toBe(
      "23505",
    );
    const listed = await admin.rpc("platform_clients", { p_id: id });
    expect(listed.error).toBeNull();
    const c = listed.data.clients[0];
    expect(c).toMatchObject({
      name: "Platform test",
      active: true,
      foundation: true,
      booking: false,
      is_demo: false,
      hours: 0,
      members: [],
    });
    expect(c.invitations).toHaveLength(1);
    inviteId = c.invitations[0].id;
    expect((await owner.from("tenants").select("*").eq("id", id)).data).toEqual(
      [],
    );
    // Platform status access is separate from private customer/catalogue access.
    expect((await admin.from("services").select("*")).data).toEqual([]);
  });
  it("binds invitations to verified email and blocks cancelled and expired invitations", async () => {
    expect(
      (await other.rpc("accept_platform_invitation", { p_id: inviteId })).error,
    ).toBeTruthy();
    sql(
      `update public.platform_invitations set expires_at=now()-interval '1 second' where id='${inviteId}';`,
    );
    expect(
      (await owner.rpc("accept_platform_invitation", { p_id: inviteId })).error,
    ).toBeTruthy();
    sql(
      `update public.platform_invitations set expires_at=now()+interval '7 days',cancelled_at=now() where id='${inviteId}';`,
    );
    expect(
      (await owner.rpc("accept_platform_invitation", { p_id: inviteId })).error,
    ).toBeTruthy();
    sql(
      `update public.platform_invitations set cancelled_at=null where id='${inviteId}';`,
    );
    expect(
      (await owner.rpc("accept_platform_invitation", { p_id: inviteId })).data,
    ).toBe(slug);
    expect(
      (await owner.from("tenants").select("slug").eq("id", id)).data,
    ).toHaveLength(1);
    expect(
      (await owner.rpc("accept_platform_invitation", { p_id: inviteId })).error,
    ).toBeTruthy();
  });
  it("protects the last owner and locks live booking until release readiness", async () => {
    const revoke = await admin.rpc("platform_mutate", {
      p_action: "membership",
      p_tenant: id,
      p_payload: { user_id: ownerId, active: false },
    });
    expect(revoke.error?.message).toContain("last owner");
    const enable = await admin.rpc("platform_mutate", {
      p_action: "update",
      p_tenant: id,
      p_payload: {
        name: "Platform test",
        address: "",
        phone: "",
        active: true,
        foundation: true,
        booking: true,
      },
    });
    expect(enable.error?.message).toContain("release checks");
  });
  it("suspension blocks current sessions at the database and can be restored", async () => {
    for (const active of [false, true]) {
      const saved = await admin.rpc("platform_mutate", {
        p_action: "update",
        p_tenant: id,
        p_payload: {
          name: "Platform test",
          address: "",
          phone: "",
          active,
          foundation: true,
          booking: false,
        },
      });
      expect(saved.error).toBeNull();
      expect(
        (await owner.from("locations").select("id").eq("tenant_id", id)).data,
      ).toHaveLength(active ? 1 : 0);
    }
  });
  it("registers unverified domains and rejects tenant owners changing verification", async () => {
    const added = await admin.rpc("platform_mutate", {
      p_action: "domain_add",
      p_tenant: id,
      p_payload: { hostname: `${slug}.example.com` },
    });
    expect(added.error).toBeNull();
    const c = (await admin.rpc("platform_clients", { p_id: id })).data
      .clients[0];
    expect(c.domains[0].verified_at).toBeNull();
    expect(
      (
        await owner.rpc("platform_mutate", {
          p_action: "domain_verify",
          p_tenant: id,
          p_payload: {
            hostname: `${slug}.example.com`,
            token: c.domains[0].verification_token,
          },
        })
      ).error,
    ).toBeTruthy();
  });
  it("revoking a platform administrator takes effect for their existing session", async () => {
    sql(
      `update private.platform_admins set active=false where user_id='${adminId}';`,
    );
    try {
      expect((await admin.rpc("platform_clients")).error).toBeTruthy();
    } finally {
      sql(
        `update private.platform_admins set active=true where user_id='${adminId}';`,
      );
    }
  });
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createSupportClient: () =>
    createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
}));

it("reconciles signed subscription events without double counting or trusting arrival order", async () => {
  const code = "fixture-" + id;
  const customer = "cus_" + id;
  const invoice = "in_" + id;
  const secret = "fixture-only";

  const billing = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const account = async () =>
    (
      await billing
        .from("billing_accounts")
        .select()
        .eq("tenant_id", id)
        .single()
        .throwOnError()
    ).data;
  const event = async (key: string, valid = true) => {
    const body = JSON.stringify({
      id: key + id,
      type: "invoice.paid",
      object: "event",
      livemode: false,
      data: { object: { id: invoice, customer } },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", valid ? secret : "invalid")
      .update(timestamp + "." + body)
      .digest("hex");
    return POST(
      new Request("http://localhost/api/stripe/subscription", {
        method: "POST",
        body,
        headers: { "stripe-signature": "t=" + timestamp + ",v1=" + signature },
      }),
    );
  };
  const start = 1796083200,
    end = 1798761600;
  const sub = {
    id: "sub_" + id,
    status: "active",
    current_period_start: start,
    current_period_end: end,
    cancel_at_period_end: false,
    items: { data: [{ quantity: 1, price: { id: code } }] },
  };
  const bill = {
    id: invoice,
    subscription: sub.id,
    charge: "ch_test",
    status: "paid",
    currency: "eur",
    amount_paid: 5000,
    amount_due: 5000,
    amount_remaining: 0,
    created: start,
    period_start: start,
    period_end: end,
    status_transitions: { paid_at: start },
    lines: { data: [] },
  };
  vi.stubEnv("BILLING_STRIPE_KEY", "sk_test_fixture");
  vi.stubEnv("BILLING_WEBHOOK_SECRET", secret);
  let requests = 0;
  const transport = vi
    .spyOn(Stripe.prototype, "rawRequest")
    .mockImplementation(async (method, path) => {
      expect(method).toBe("GET");
      const u = new URL(path, "https://api.stripe.com");
      expect(["/v1/subscriptions", "/v1/invoices", "/v1/refunds"]).toContain(
        u.pathname,
      );
      requests++;
      const data =
        u.pathname === "/v1/subscriptions"
          ? [sub]
          : u.pathname === "/v1/invoices"
            ? [bill]
            : [
                {
                  id: "refund",
                  amount: 500,
                  status: "succeeded",
                  created: end,
                },
              ];
      return { data, has_more: false };
    });
  try {
    sql(`insert into public.billing_plans(code,label,features,monthly_minor,price_id) values ('${code}','Fixture','{booking}',5000,'${code}');
 update public.billing_accounts set customer_id='${customer}',pending='${code}',enforce=true where tenant_id='${id}';`);
    expect((await event("fake", false)).status).toBe(400);
    expect(requests).toBe(0);
    expect((await event("first")).status).toBe(204);
    expect((await account()).state).toBe("active");
    const count = requests;
    await event("first");
    expect(requests).toBe(count);
    const concurrent = await Promise.all([
      event("parallelA"),
      event("parallelB"),
    ]);
    expect(concurrent.map((response) => response.status)).toEqual([204, 204]);
    const { data: events } = await billing
      .from("billing_events")
      .select("processed_at")
      .eq("tenant_id", id)
      .throwOnError();
    expect(events).toHaveLength(3);
    expect(events.every((row) => row.processed_at)).toBe(true);
    sub.status = "past_due";
    await event("older");
    expect((await account()).state).toBe("past_due");
    expect((await owner.from("billing_invoices").select()).error).toBeTruthy();
    const result = await billing
      .from("billing_invoices")
      .select()
      .eq("tenant_id", id)
      .throwOnError();
    expect(result.data).toHaveLength(1);
    expect(result.data[0].adjustments).toHaveLength(1);
    Object.assign(bill, {
      status: "open",
      amount_remaining: 5000,
      amount_paid: 0,
      attempt_count: 1,
      status_transitions: { paid_at: null },
    });
    await sync(id);
    await sync(id);
    const notices = () =>
      billing
        .from("billing_notices")
        .select()
        .eq("tenant_id", id)
        .is("resolved_at", null)
        .throwOnError();
    expect((await notices()).data).toHaveLength(1);
    Object.assign(bill, {
      status: "paid",
      amount_remaining: 0,
      amount_paid: 5000,
      status_transitions: { paid_at: end },
    });
    sub.status = "active";
    await sync(id);
    expect((await notices()).data).toHaveLength(0);
    sub.status = "canceled";
    await sync(id);
    expect((await account()).state).toBe("canceled");
  } finally {
    transport.mockRestore();
    vi.unstubAllEnvs();
    sql(
      `update public.billing_accounts set plan='legacy',pending=null where tenant_id='${id}';delete from public.billing_plans where code='${code}';`,
    );
  }
});
