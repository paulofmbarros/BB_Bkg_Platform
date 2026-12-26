import { it, expect, vi } from "vitest";
import type Stripe from "stripe";
import { permitted } from "@/modules/connect/controls";
import { inspectIntent, matches } from "@/modules/connect/reconcile";
import { describe as describeEvent } from "@/modules/connect/events";
import { GET } from "@/app/api/stripe/reconcile/route";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupportClient: vi.fn() }));
const off = {
  scope: "global",
  reason: "testing",
  paused: false,
  billing: false,
  onboarding: false,
  refunds: false,
  deposits: false,
  prepayments: false,
};
it.each([
  "billing",
  "onboarding",
  "refunds",
  "deposits",
  "prepayments",
] as const)(
  "fails closed and requires two independent gates for %s",
  (feature) => {
    const on = { ...off, [feature]: true };
    expect(permitted(feature, null, on)).toBe(false);
    expect(permitted(feature, on, null)).toBe(false);
    expect(permitted(feature, on, off)).toBe(false);
    expect(permitted(feature, off, on)).toBe(false);
    expect(permitted(feature, { ...on, paused: true }, on)).toBe(false);
    expect(permitted(feature, on, { ...on, paused: true })).toBe(false);
    expect(permitted(feature, on, on)).toBe(true);
  },
);
const p = { tenant_id: "shop", appointment_id: "visit", amount_minor: 1000 };
const metadata = {
  tenant_id: p.tenant_id,
  appointment_id: p.appointment_id,
  source: "noma_revenue_protection",
};
it("rejects foreign tenant, appointment, currency and amount", () => {
  expect(matches(p, metadata, 1000, "eur")).toBe(true);
  expect(matches(p, { ...metadata, tenant_id: "other" }, 1000, "eur")).toBe(
    false,
  );
  expect(
    matches(p, { ...metadata, appointment_id: "other" }, 1000, "eur"),
  ).toBe(false);
  expect(matches(p, metadata, 999, "eur")).toBe(false);
  expect(matches(p, metadata, 1000, "usd")).toBe(false);
});
it("only counts successful refunds and identifies unsettled and disputed funds", async () => {
  const retrieve = vi.fn().mockResolvedValue({
    status: "succeeded",
    livemode: false,
    amount_received: 1000,
    currency: "eur",
    metadata,
    latest_charge: {
      captured: true,
      paid: true,
      amount_captured: 1000,
      amount_refunded: 300,
      payment_intent: "pi_test",
      disputed: true,
    },
  });
  const list = vi.fn().mockReturnValue(
    ["succeeded", "pending", "failed"].map((status) => ({
      id: "re_" + status,
      currency: "eur",
      payment_intent: "pi_test",
      amount: 300,
      status,
    })),
  );
  expect(
    await inspectIntent(
      { paymentIntents: { retrieve }, refunds: { list } } as unknown as Stripe,
      "acct_shop",
      "pi_test",
      p,
    ),
  ).toEqual({
    reference: "re_succeeded",
    refunded: 300,
    pending: true,
    disputed: true,
  });
  expect(list).toHaveBeenCalledWith(expect.anything(), {
    stripeAccount: "acct_shop",
  });
});
it.each([
  [
    "account.updated",
    { id: "acct_shop", charges_enabled: false, payouts_enabled: false },
    "restricted",
  ],
  ["payout.failed", { failure_code: "account_closed" }, "account_closed"],
  ["charge.dispute.created", { status: "needs_response" }, "needs_response"],
  ["charge.dispute.closed", { status: "lost" }, "lost"],
  [
    "payment_intent.payment_failed",
    { metadata, last_payment_error: { code: "card_declined" } },
    "card_declined",
  ],
  ["payment_intent.payment_failed", { metadata: {} }, null],
  ["refund.failed", { status: "failed" }, "failed"],
] as const)(
  "normalizes %s without copying sensitive fields",
  (type, object, expected) => {
    expect(
      describeEvent({
        type,
        account: "acct_shop",
        data: { object },
      } as unknown as Stripe.Event),
    ).toBe(expected);
  },
);
it("rejects an unauthenticated reconciliation job", async () => {
  vi.stubEnv("APP_ORIGIN", "https://barbershop-os-staging.vercel.app");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_URL",
    "https://atliuoyvxnpetqhwfakm.supabase.co",
  );
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.stubEnv("CRON_SECRET", "test");
  try {
    expect((await GET(new Request("https://example.test/"))).status).toBe(401);
  } finally {
    vi.unstubAllEnvs();
  }
});
