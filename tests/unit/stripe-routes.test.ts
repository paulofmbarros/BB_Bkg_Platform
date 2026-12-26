import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import Stripe from "stripe";
import { NextRequest } from "next/server";
import { POST as deposit } from "@/app/api/stripe/webhook/route";
import { POST as billing } from "@/app/api/stripe/subscription/route";
import { POST as checkout } from "@/app/api/booking/deposit/route";
import { AccountBusy, sync } from "@/modules/billing/provider";
import * as sdk from "@/lib/stripe";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createSupportClient: () => db,
  createPublicClient: () => db,
}));
vi.mock("@/modules/billing/provider", () => ({
  AccountBusy: class extends Error {},
  sync: vi.fn(),
}));

const secret = "whsec_fixture";
const appointment = "6528010b-08d3-4fbb-acdc-42da573e81f5";
const metadata = {
  appointment_id: appointment,
  source: "noma_revenue_protection",
};
const session = {
  id: "cs_test_session",
  mode: "payment",
  payment_status: "paid",
  metadata,
  status: "complete",
  payment_intent: "pi_fixture",
  currency: "eur",
  amount_total: 1000,
};
const rpc = vi.fn();
const rows: Record<string, unknown> = {};
const db = {
  rpc,
  from(table: string) {
    return {
      select() {
        return this;
      },
      eq() {
        return this;
      },
      order() {
        return this;
      },
      limit() {
        return this;
      },
      upsert() {
        return this;
      },
      single() {
        return this;
      },
      maybeSingle() {
        return this;
      },
      throwOnError() {
        return { data: rows[table] };
      },
      data: rows[table],
    };
  },
};
function signed(type: string, object: object, live = false, account?: string) {
  const payload = JSON.stringify({
    created: Math.floor(Date.now() / 1000),
    id: "evt_fixture",
    object: "event",
    type,
    data: { object },
    livemode: live,
    account,
  });
  return new Request("https://example.test/", {
    method: "POST",
    body: payload,
    headers: {
      ...(account ? { "x-connect-relay": "1" } : {}),
      "stripe-signature": Stripe.webhooks.generateTestHeaderString({
        payload,
        secret: account
          ? createHmac("sha256", secret)
              .update("connect-staging-v1")
              .digest("hex")
          : secret,
      }),
    },
  });
}
beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", "https://barbershop-os-staging.vercel.app");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_URL",
    "https://atliuoyvxnpetqhwfakm.supabase.co",
  );
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
  vi.stubEnv("BILLING_WEBHOOK_SECRET", secret);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  rows.appointment_deposit_payments = {
    appointment_id: appointment,
    status: "pending",
    amount_minor: 1000,
  };
  rows.billing_events = { processed_at: null };
  rows.billing_accounts = { tenant_id: "pilot" };
  rpc.mockResolvedValue({ error: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
describe("sandbox webhook delivery", () => {
  it("credits only the correct signed connected account", async () => {
    rows.appointment_deposit_payments = {
      appointment_id: appointment,
      tenant_id: appointment,
      stripe_account: "acct_shop",
      amount_minor: 1000,
      status: "pending",
    };
    const payload = {
      ...session,
      metadata: { ...metadata, tenant_id: appointment },
    };
    for (const account of [undefined, "acct_other"])
      await deposit(
        signed("checkout.session.completed", payload, false, account),
      );
    expect(rpc).not.toHaveBeenCalled();
    await deposit(
      signed("checkout.session.completed", payload, false, "acct_shop"),
    );
    expect(rpc).toHaveBeenCalledOnce();
  });
  it("rejects live keys and signed live events", async () => {
    expect(() => sdk.sandboxStripe("sk_live_fixture")).toThrow();
    expect(
      (await deposit(signed("checkout.session.completed", session, true)))
        .status,
    ).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("waits for payment, credits only the matching deposit and ignores replay", async () => {
    await deposit(
      signed("checkout.session.completed", {
        ...session,
        payment_status: "unpaid",
      }),
    );
    expect(rpc).not.toHaveBeenCalled();
    expect(
      (
        await deposit(
          signed("checkout.session.async_payment_succeeded", session),
        )
      ).status,
    ).toBe(204);
    expect(rpc).toHaveBeenCalledWith("finalize_stripe_deposit", {
      p_paid: true,
      p_payment_intent: "pi_fixture",
      p_session: session.id,
    });
    rows.appointment_deposit_payments = { status: "paid" };
    await deposit(signed("checkout.session.expired", session));
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it.each([
    { amount_total: 10 },
    { currency: "usd" },
    { payment_intent: null },
    { metadata: { ...metadata, appointment_id: "other" } },
  ])("fails closed on payment mismatch %j", async (change) => {
    expect(
      (
        await deposit(
          signed("checkout.session.completed", { ...session, ...change }),
        )
      ).status,
    ).toBe(503);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("asks Stripe to retry delivery before registration", async () => {
    rows.appointment_deposit_payments = null;
    expect(
      (await deposit(signed("checkout.session.completed", session))).status,
    ).toBe(503);
  });
  it("rejects connected relay outside staging and acknowledges unrelated sessions", async () => {
    vi.stubEnv("APP_ORIGIN", "https://example.org");
    expect(
      (
        await deposit(
          signed("checkout.session.completed", session, false, "acct_shop"),
        )
      ).status,
    ).toBe(400);

    vi.stubEnv("APP_ORIGIN", "https://barbershop-os-staging.vercel.app");
    expect(
      (
        await deposit(
          signed("checkout.session.completed", {
            ...session,
            mode: "subscription",
          }),
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await deposit(
          signed("checkout.session.async_payment_succeeded", {
            ...session,
            payment_status: "unpaid",
          }),
        )
      ).status,
    ).toBe(503);
    expect(
      (await deposit(signed("checkout.session.expired", session))).status,
    ).toBe(204);
    expect(rpc).toHaveBeenCalledWith("finalize_stripe_deposit", {
      p_session: session.id,
      p_payment_intent: null,
      p_paid: false,
    });
  });
  it("handles platform and connected charge.refunded deliveries and retries on unsettled refunds or errors", async () => {
    const baseCharge = {
      id: "ch_1",
      payment_intent: "pi_fixture",
      currency: "eur",
      amount: 1000,
      amount_refunded: 500,
      metadata: { ...metadata, tenant_id: appointment },
      refunds: { data: [{ id: "re_platform" }] },
    };

    // Unrelated charge ignored
    expect(
      (
        await deposit(
          signed("charge.refunded", { ...baseCharge, metadata: {} }),
        )
      ).status,
    ).toBe(204);

    // Missing payment retries
    rows.appointment_deposit_payments = null;
    expect((await deposit(signed("charge.refunded", baseCharge))).status).toBe(
      503,
    );

    // Platform refund succeeds
    rows.appointment_deposit_payments = {
      id: "pay_1",
      stripe_account: null,
      tenant_id: appointment,
      appointment_id: appointment,
      amount_minor: 1000,
    };
    expect((await deposit(signed("charge.refunded", baseCharge))).status).toBe(
      204,
    );
    expect(rpc).toHaveBeenCalledWith("finalize_stripe_refund", {
      p_payment_intent: "pi_fixture",
      p_refund: "re_platform",
      p_amount: 500,
    });

    // Connected account mismatch is acknowledged without refunding
    rows.appointment_deposit_payments = {
      id: "pay_1",
      stripe_account: "acct_shop",
      tenant_id: appointment,
      appointment_id: appointment,
      amount_minor: 1000,
    };
    expect(
      (
        await deposit(
          signed("charge.refunded", baseCharge, false, "acct_other"),
        )
      ).status,
    ).toBe(204);
    expect(rpc).toHaveBeenCalledTimes(1);

    // Connected refund inspects Stripe intent and retries when pending, succeeds when settled
    const client = sdk.sandboxStripe("sk_test_fixture");
    vi.spyOn(sdk, "sandboxStripe").mockReturnValue(client);
    vi.spyOn(client.paymentIntents, "retrieve").mockResolvedValue({
      status: "succeeded",
      livemode: false,
      amount_received: 1000,
      currency: "eur",
      metadata: { ...metadata, tenant_id: appointment },
      latest_charge: {
        captured: true,
        paid: true,
        amount_captured: 1000,
        amount_refunded: 500,
        payment_intent: "pi_fixture",
        disputed: false,
      },
    } as unknown as Stripe.Response<Stripe.PaymentIntent>);
    const listSpy = vi
      .spyOn(client.refunds, "list")
      .mockReturnValueOnce([
        {
          id: "re_pending",
          currency: "eur",
          payment_intent: "pi_fixture",
          amount: 500,
          status: "pending",
        },
      ] as unknown as Stripe.ApiListPromise<Stripe.Refund>)
      .mockReturnValueOnce([
        {
          id: "re_settled",
          currency: "eur",
          payment_intent: "pi_fixture",
          amount: 500,
          status: "succeeded",
        },
      ] as unknown as Stripe.ApiListPromise<Stripe.Refund>);

    expect(
      (await deposit(signed("charge.refunded", baseCharge, false, "acct_shop")))
        .status,
    ).toBe(503);
    expect(
      (await deposit(signed("charge.refunded", baseCharge, false, "acct_shop")))
        .status,
    ).toBe(204);
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith("finalize_stripe_refund", {
      p_payment_intent: "pi_fixture",
      p_refund: "re_settled",
      p_amount: 500,
    });

    // Connected default event invokes notice and catches unexpected errors with 503
    rows.connect_accounts = { tenant_id: appointment };
    expect(
      (
        await deposit(
          signed(
            "payout.paid",
            { id: "po_1", status: "paid", failure_code: null },
            false,
            "acct_shop",
          ),
        )
      ).status,
    ).toBe(204);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    rows.appointment_deposit_payments = {
      id: "pay_1",
      stripe_account: null,
      tenant_id: appointment,
      appointment_id: appointment,
      amount_minor: 1000,
    };
    rpc.mockRejectedValueOnce(new Error("db down"));
    expect((await deposit(signed("charge.refunded", baseCharge))).status).toBe(
      503,
    );
    expect(warn).toHaveBeenCalledOnce();
  });
  it("rechecks the event after a competing lease processes it", async () => {
    vi.mocked(sync).mockImplementationOnce(async () => {
      rows.billing_events = { processed_at: "done" };
      throw new AccountBusy();
    });
    const req = () =>
      signed("invoice.paid", { id: "in_fixture", customer: "cus_fixture" });
    expect((await billing(req())).status).toBe(204);
    expect((await billing(req())).status).toBe(204);
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it("retries a busy account and does not acknowledge failed reconciliation", async () => {
    vi.mocked(sync)
      .mockRejectedValueOnce(new AccountBusy())
      .mockRejectedValueOnce(new Error("network"));
    expect(
      (
        await billing(
          signed("invoice.paid", { id: "in_fixture", customer: "cus_fixture" }),
        )
      ).status,
    ).toBe(503);
    expect(sync).toHaveBeenCalledTimes(2);
  });
});
describe("deposit initiation", () => {
  const client = sdk.sandboxStripe("sk_test_fixture");
  beforeEach(() => {
    rows.payment_controls = {
      paused: false,
      deposits: true,
      prepayments: true,
    };
    rows.connect_accounts = { account_id: "acct_shop" };
    vi.spyOn(client.accounts, "retrieve").mockResolvedValue({
      id: "acct_shop",
      metadata: { tenant_id: appointment },
      country: "PT",
      charges_enabled: true,
      payouts_enabled: true,
      capabilities: { card_payments: "active" },
    } as unknown as Stripe.Response<Stripe.Account>);
    vi.spyOn(sdk, "sandboxStripe").mockReturnValue(client);
  });
  const request = () =>
    new NextRequest("https://pilot.example/api/booking/deposit", {
      method: "POST",
      headers: { host: "pilot.example", origin: "https://pilot.example" },
      body: JSON.stringify({ token: "a".repeat(64) }),
    });
  function details(pending_session: string | null) {
    return {
      data: {
        appointment_id: appointment,
        tenant_id: appointment,
        price_minor: 2000,
        customer_email: "test@example.com",
        business_name: "Pilot",
        is_demo: false,
        service_name: "Cut",
        starts_at: "2099-01-01",
        appointment_status: "confirmed",
        deposit_required_minor: 1000,
        deposit_paid_minor: 0,
        pending_session,
      },
    };
  }
  it("keeps an unresolved session pending when Stripe is unavailable", async () => {
    rpc.mockResolvedValueOnce(details(session.id));
    const send = vi.spyOn(client.checkout.sessions, "create");
    const transport = vi
      .spyOn(client.checkout.sessions, "retrieve")
      .mockRejectedValue(new Error("timeout"));
    expect((await checkout(request())).status).toBe(503);
    expect(transport).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledOnce();
  });
  it("does not fall back to platform Checkout for an unmapped shop", async () => {
    rows.connect_accounts = null;
    rpc.mockResolvedValueOnce(details(null));
    const create = vi.spyOn(client.checkout.sessions, "create");
    expect((await checkout(request())).status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  });
  it.each([
    ["full", 2000],
    ["deposit", 1000],
  ] as const)(
    "registers the %s amount on the server-selected merchant",
    async (kind, amount) => {
      rows.appointment_deposit_payments = null;
      const fixture = details(null);
      fixture.data.deposit_required_minor = amount;
      rpc.mockResolvedValueOnce(fixture);
      const create = vi
        .spyOn(client.checkout.sessions, "create")
        .mockResolvedValue({
          status: "open",
          id: "cs_test_fixture",
          url: "https://checkout.stripe.com/example",
          livemode: false,
        } as Stripe.Response<Stripe.Checkout.Session>);
      expect((await checkout(request())).status).toBe(200);
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ kind }),
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({ unit_amount: amount }),
            }),
          ],
        }),
        expect.objectContaining({ stripeAccount: "acct_shop" }),
      );
      expect(rpc).toHaveBeenCalledWith(
        "register_stripe_deposit_checkout",
        expect.objectContaining({ p_account: "acct_shop", p_amount: amount }),
      );
    },
  );
  it("uses the same attempt key across concurrent initiations", async () => {
    rpc.mockImplementation(async (name) =>
      name === "booking_deposit_details" ? details(null) : { error: null },
    );
    rows.appointment_deposit_payments = null;
    const create = vi
      .spyOn(client.checkout.sessions, "create")
      .mockRejectedValue(new Error("timeout"));
    await Promise.all([checkout(request()), checkout(request())]);
    expect(create).toHaveBeenCalledTimes(2);
    for (const call of create.mock.calls)
      expect(call[1]).toEqual({
        stripeAccount: "acct_shop",
        idempotencyKey: "deposit-" + appointment + "-initial",
      });
  });
});
