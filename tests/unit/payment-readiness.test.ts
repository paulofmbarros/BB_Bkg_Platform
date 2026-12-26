import { afterEach, describe, it, expect, vi } from "vitest";
import type Stripe from "stripe";
import { permitted } from "@/modules/connect/controls";
import {
  inspectIntent,
  matches,
  reviewPayments,
} from "@/modules/connect/reconcile";
import {
  describe as describeEvent,
  logEvent,
  notice,
} from "@/modules/connect/events";
import { GET } from "@/app/api/stripe/reconcile/route";
import { createSupportClient } from "@/lib/supabase/server";
import * as sdk from "@/lib/stripe";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupportClient: vi.fn() }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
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

function stubStagingEnv() {
  vi.stubEnv("APP_ORIGIN", "https://barbershop-os-staging.vercel.app");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_URL",
    "https://atliuoyvxnpetqhwfakm.supabase.co",
  );
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.stubEnv("CRON_SECRET", "cron-secret");
}

function makeSupportDb(options: {
  payments?: unknown[];
  connectAccount?: { account_id?: string; tenant_id?: string } | null;
  appointment?: { status: string; starts_at: string };
  onUpdate?: (values: Record<string, unknown>) => void;
  onUpsert?: (values: Record<string, unknown>) => void;
  onRpc?: (name: string, args: Record<string, unknown>) => void;
}) {
  return {
    rpc: vi.fn((name: string, args: Record<string, unknown>) => {
      options.onRpc?.(name, args);
      return { throwOnError: vi.fn().mockResolvedValue({ data: null }) };
    }),
    from(table: string) {
      const chain = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        not: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        single: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockReturnThis(),
        update: vi.fn((values: Record<string, unknown>) => {
          options.onUpdate?.(values);
          return chain;
        }),
        upsert: vi.fn((values: Record<string, unknown>) => {
          options.onUpsert?.(values);
          return chain;
        }),
        throwOnError: vi.fn().mockImplementation(async () => {
          if (table === "appointment_deposit_payments")
            return { data: options.payments ?? [] };
          if (table === "connect_accounts")
            return { data: options.connectAccount ?? null };
          if (table === "appointments")
            return {
              data: options.appointment ?? {
                status: "confirmed",
                starts_at: "2099-01-01T12:00:00Z",
              },
            };
          return { data: null };
        }),
      };
      return chain;
    },
  };
}

describe("connect events logging and normalization", () => {
  it("handles enabled accounts, foreign accounts, payouts, unknown refunds, and unrelated events", () => {
    expect(
      describeEvent({
        type: "account.updated",
        account: "acct_shop",
        data: {
          object: {
            id: "acct_shop",
            charges_enabled: true,
            payouts_enabled: true,
            capabilities: { card_payments: "active" },
          },
        },
      } as unknown as Stripe.Event),
    ).toBe("enabled");
    expect(
      describeEvent({
        type: "account.updated",
        account: "acct_shop",
        data: { object: { id: "acct_other" } },
      } as unknown as Stripe.Event),
    ).toBeNull();
    expect(
      describeEvent({
        type: "payout.paid",
        account: "acct_shop",
        data: { object: { status: "paid", failure_code: null } },
      } as unknown as Stripe.Event),
    ).toBe("paid");
    expect(
      describeEvent({
        type: "refund.updated",
        account: "acct_shop",
        data: { object: { status: null } },
      } as unknown as Stripe.Event),
    ).toBe("unknown");
    expect(
      describeEvent({
        type: "customer.created",
        account: "acct_shop",
        data: { object: { id: "cus_1" } },
      } as unknown as Stripe.Event),
    ).toBeNull();
  });

  it("records connected events via logEvent and notice and ignores events without account or tenant", async () => {
    const upserted: Record<string, unknown>[] = [];
    vi.mocked(createSupportClient).mockReturnValue(
      makeSupportDb({
        connectAccount: { tenant_id: "shop" },
        onUpsert: (v) => upserted.push(v),
      }) as unknown as ReturnType<typeof createSupportClient>,
    );

    await logEvent(
      {
        id: "evt_no_acct",
        type: "payout.paid",
        created: 1_700_000_000,
        data: { object: { id: "po_1" } },
      } as unknown as Stripe.Event,
      "shop",
      "paid",
    );
    expect(upserted).toHaveLength(0);

    await notice({
      id: "evt_no_acct",
      type: "payout.paid",
      created: 1_700_000_000,
      data: { object: { id: "po_1", status: "paid" } },
    } as unknown as Stripe.Event);
    await notice({
      id: "evt_ignored",
      account: "acct_shop",
      type: "customer.created",
      created: 1_700_000_000,
      data: { object: { id: "cus_1" } },
    } as unknown as Stripe.Event);
    expect(upserted).toHaveLength(0);

    await notice({
      id: "evt_paid",
      account: "acct_shop",
      type: "payout.paid",
      created: 1_700_000_000,
      data: { object: { id: "po_1", status: "paid", failure_code: null } },
    } as unknown as Stripe.Event);
    expect(upserted).toEqual([
      expect.objectContaining({
        event_id: "evt_paid",
        tenant_id: "shop",
        stripe_account: "acct_shop",
        resource: "po_1",
        detail: "paid",
      }),
    ]);
  });
});

describe("connect payment reconciliation and cron route", () => {
  it("rejects mismatched payment intents and mismatched refunds in inspectIntent", async () => {
    const badIntent = {
      paymentIntents: {
        retrieve: vi.fn().mockResolvedValue({
          status: "succeeded",
          livemode: true,
          amount_received: 1000,
          currency: "eur",
          metadata,
          latest_charge: null,
        }),
      },
      refunds: { list: vi.fn() },
    } as unknown as Stripe;
    await expect(
      inspectIntent(badIntent, "acct_shop", "pi_test", p),
    ).rejects.toThrow("Payment mismatch");

    const badRefund = {
      paymentIntents: {
        retrieve: vi.fn().mockResolvedValue({
          status: "succeeded",
          livemode: false,
          amount_received: 1000,
          currency: "eur",
          metadata,
          latest_charge: {
            captured: true,
            paid: true,
            amount_captured: 1000,
            amount_refunded: 0,
            payment_intent: "pi_test",
            disputed: false,
          },
        }),
      },
      refunds: {
        list: vi.fn().mockReturnValue([
          {
            id: "re_bad",
            currency: "usd",
            payment_intent: "pi_test",
            amount: 100,
            status: "succeeded",
          },
        ]),
      },
    } as unknown as Stripe;
    await expect(
      inspectIntent(badRefund, "acct_shop", "pi_test", p),
    ).rejects.toThrow("Refund mismatch");
  });

  it("rejects reviewPayments outside staging and returns 404 from cron route", async () => {
    vi.stubEnv("APP_ORIGIN", "https://example.org");
    await expect(reviewPayments()).rejects.toThrow("Staging only");
    expect((await GET(new Request("https://example.test/"))).status).toBe(404);
  });

  it("reconciles open, expired, completed+refunded, and failing payments and exposes cron status", async () => {
    stubStagingEnv();
    const basePayment = {
      id: "pay_1",
      tenant_id: "shop",
      appointment_id: "visit",
      amount_minor: 1000,
      refunded_minor: 0,
      provider: "stripe",
      provider_reference: "cs_1",
      provider_payment_intent: null,
      stripe_account: "acct_shop",
      status: "pending",
    };

    const stripeClient = {
      accounts: {
        retrieve: vi.fn().mockResolvedValue({
          id: "acct_shop",
          country: "PT",
          metadata: { tenant_id: "shop" },
          charges_enabled: true,
          payouts_enabled: true,
          capabilities: { card_payments: "active" },
        }),
      },
      checkout: {
        sessions: {
          retrieve: vi.fn(),
          expire: vi.fn(),
        },
      },
      paymentIntents: { retrieve: vi.fn() },
      refunds: { list: vi.fn() },
    };
    vi.spyOn(sdk, "sandboxStripe").mockReturnValue(
      stripeClient as unknown as Stripe,
    );

    const rpcs: Array<[string, Record<string, unknown>]> = [];
    const updates: Record<string, unknown>[] = [];
    vi.mocked(createSupportClient).mockImplementation(
      () =>
        makeSupportDb({
          payments: [
            { ...basePayment, id: "pay_open", provider_reference: "cs_open" },
            {
              ...basePayment,
              id: "pay_expire",
              provider_reference: "cs_expire",
            },
            {
              ...basePayment,
              id: "pay_complete",
              provider_reference: "cs_complete",
            },
            {
              ...basePayment,
              id: "pay_mismatch",
              provider_reference: "cs_mismatch",
            },
          ],
          connectAccount: { account_id: "acct_shop" },
          appointment: {
            status: "confirmed",
            starts_at: "2099-01-01T12:00:00Z",
          },
          onRpc: (name, args) => rpcs.push([name, args]),
          onUpdate: (v) => updates.push(v),
        }) as unknown as ReturnType<typeof createSupportClient>,
    );

    stripeClient.checkout.sessions.retrieve.mockImplementation(
      async (id: string) => {
        if (id === "cs_open")
          return {
            id,
            livemode: false,
            mode: "payment",
            status: "open",
            amount_total: 1000,
            currency: "eur",
            metadata,
          };
        if (id === "cs_expire")
          return {
            id,
            livemode: false,
            mode: "payment",
            status: "expired",
            amount_total: 1000,
            currency: "eur",
            metadata,
          };
        if (id === "cs_complete")
          return {
            id,
            livemode: false,
            mode: "payment",
            status: "complete",
            payment_status: "paid",
            payment_intent: "pi_complete",
            amount_total: 1000,
            currency: "eur",
            metadata,
          };
        return {
          id,
          livemode: true,
          mode: "payment",
          status: "complete",
          amount_total: 1000,
          currency: "eur",
          metadata,
        };
      },
    );
    stripeClient.paymentIntents.retrieve.mockResolvedValue({
      status: "succeeded",
      livemode: false,
      amount_received: 1000,
      currency: "eur",
      metadata,
      latest_charge: {
        captured: true,
        paid: true,
        amount_captured: 1000,
        amount_refunded: 400,
        payment_intent: "pi_complete",
        disputed: false,
      },
    });
    stripeClient.refunds.list.mockReturnValue([
      {
        id: "re_400",
        currency: "eur",
        payment_intent: "pi_complete",
        amount: 400,
        status: "succeeded",
      },
    ]);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res503 = await GET(
      new Request("https://example.test/api/stripe/reconcile", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(res503.status).toBe(503);
    expect(res503.headers.get("Cache-Control")).toBe("no-store");
    expect(await res503.json()).toEqual({ checked: 4, failed: 1 });
    expect(warn).toHaveBeenCalledOnce();
    expect(rpcs).toContainEqual([
      "finalize_stripe_deposit",
      { p_session: "cs_expire", p_payment_intent: null, p_paid: false },
    ]);
    expect(rpcs).toContainEqual([
      "finalize_stripe_deposit",
      {
        p_session: "cs_complete",
        p_payment_intent: "pi_complete",
        p_paid: true,
      },
    ]);
    expect(rpcs).toContainEqual([
      "finalize_stripe_refund",
      {
        p_payment_intent: "pi_complete",
        p_amount: 400,
        p_refund: "re_400",
      },
    ]);
    expect(updates.filter((u) => u.review_error === true)).toHaveLength(1);

    // Explicit filter with expire: true expires an open session cleanly and returns 200 on cron with 0 failures
    stripeClient.checkout.sessions.expire.mockResolvedValue({
      id: "cs_open",
      livemode: false,
      mode: "payment",
      status: "expired",
      amount_total: 1000,
      currency: "eur",
      metadata,
    });
    vi.mocked(createSupportClient).mockImplementation(
      () =>
        makeSupportDb({
          payments: [
            { ...basePayment, id: "pay_open", provider_reference: "cs_open" },
          ],
          connectAccount: { account_id: "acct_shop" },
        }) as unknown as ReturnType<typeof createSupportClient>,
    );
    expect(
      await reviewPayments({
        tenant: "shop",
        payment: "pay_open",
        expire: true,
      }),
    ).toEqual({ checked: 1, failed: 0 });
    expect(stripeClient.checkout.sessions.expire).toHaveBeenCalledWith(
      "cs_open",
      {},
      { stripeAccount: "acct_shop", idempotencyKey: "expire-pay_open" },
    );

    vi.mocked(createSupportClient).mockImplementation(
      () =>
        makeSupportDb({
          payments: [],
        }) as unknown as ReturnType<typeof createSupportClient>,
    );
    const res200 = await GET(
      new Request("https://example.test/api/stripe/reconcile", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(res200.status).toBe(200);
    expect(await res200.json()).toEqual({ checked: 0, failed: 0 });
  });
});
