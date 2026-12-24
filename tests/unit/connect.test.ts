import { afterEach, expect, it, vi } from "vitest";
import {
  enabled,
  exercise,
  owner,
  pilot,
  status,
  onboard,
} from "@/modules/connect/server";
import { requireTenant } from "@/modules/tenancy/context";
vi.mock("server-only", () => ({}));
vi.mock("@/modules/tenancy/context", () => ({ requireTenant: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupportClient: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());
function staging() {
  vi.stubEnv("APP_ORIGIN", "https://barbershop-os-staging.vercel.app");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_URL",
    "https://atliuoyvxnpetqhwfakm.supabase.co",
  );
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
}
it("requires staging, staging database and sandbox key", () => {
  staging();
  expect(enabled()).toBe(true);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_fixture");
  expect(enabled()).toBe(false);
  staging();
  vi.stubEnv("APP_ORIGIN", "https://example.org");
  expect(enabled()).toBe(false);
  staging();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.org");
  expect(enabled()).toBe(false);
});
it.each([
  ["manager", false, false],
  ["owner", true, false],
  ["owner", false, true],
])("blocks role %s support %s demo %s", async (role, supportMode, is_demo) => {
  staging();
  vi.mocked(requireTenant).mockResolvedValueOnce({
    role,
    supportMode,
    tenant: { active: true, is_demo, currency: "EUR" },
  } as Awaited<ReturnType<typeof requireTenant>>);
  await expect(owner("pilot")).rejects.toThrow("Connect unavailable");
});
function fixture() {
  const account = {
    id: "acct_shop",
    country: "PT",
    controller: {
      stripe_dashboard: { type: "full" },
      fees: { payer: "account" },
      losses: { payments: "stripe" },
    },
    charges_enabled: true,
    payouts_enabled: true,
    capabilities: { card_payments: "active" },
  };
  const table = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    single: vi.fn().mockReturnThis(),
    throwOnError: vi.fn(),
  };
  const stripe = {
    accounts: { retrieve: async () => account },
    paymentIntents: {
      create: vi
        .fn()
        .mockResolvedValue({
          id: "pi_test",
          amount_received: 1000,
          status: "succeeded",
        }),
      retrieve: vi.fn().mockResolvedValue({ status: "succeeded" }),
    },
    balance: {
      retrieve: vi
        .fn()
        .mockResolvedValue({ available: [{ currency: "eur", amount: 600 }] }),
    },
    payouts: { create: vi.fn().mockResolvedValue({ id: "po_test" }) },
    v2: {
      core: {
        accountLinks: { create: vi.fn().mockResolvedValue({ url: "link" }) },
      },
    },
  };
  const ctx = {
    id: pilot,
    row: {
      account_id: "acct_shop",
      pilot_payment: null,
      pilot_payout: null,
      tenant_id: pilot,
    },
    stripe,
    table,
    url: "https://example.org/settings",
  } as unknown as Awaited<ReturnType<typeof owner>>;
  return { ctx, account, stripe };
}
it("reuses the merchant on retry", async () => {
  const { ctx, stripe } = fixture();
  expect(await onboard(ctx)).toBe("link");
  expect(stripe.v2.core.accountLinks.create).toHaveBeenCalledWith(
    expect.objectContaining({ account: "acct_shop" }),
  );
});
it("requires both capabilities and pilot identity", async () => {
  const { ctx, account, stripe } = fixture();
  account.payouts_enabled = false;
  expect(await status(ctx)).toMatchObject({ charges: true, payouts: false });
  await expect(exercise(ctx, "charge")).rejects.toThrow();
  await expect(exercise({ ...ctx, id: "other" }, "charge")).rejects.toThrow();
  expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
});
it("scopes direct charges and payouts to the connected shop and ignores repeated submissions", async () => {
  const { ctx, stripe } = fixture();
  await exercise(ctx, "charge");
  ctx.row!.pilot_payment = "pi_test";
  await exercise(ctx, "charge");
  expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
  expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
    expect.objectContaining({ amount: 1000 }),
    { stripeAccount: "acct_shop", idempotencyKey: "direct-" + pilot },
  );
  expect(stripe.payouts.create).not.toHaveBeenCalled();
  await exercise(ctx, "payout");
  expect(stripe.payouts.create).toHaveBeenCalledWith(
    expect.objectContaining({ amount: 500 }),
    { stripeAccount: "acct_shop", idempotencyKey: "payout-" + pilot },
  );
  ctx.row!.pilot_payout = "po_test";
  await expect(exercise(ctx, "payout")).rejects.toThrow();
  expect(stripe.payouts.create).toHaveBeenCalledTimes(1);
});
