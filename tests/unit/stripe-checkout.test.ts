import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { subscriptionCheckout } from "@/modules/billing/checkout";

const back = "https://staging.example/workspace/pilot/settings";
const open = {
  id: "cs_test_offer",
  customer: "cus_test",
  mode: "subscription",
  livemode: false,
  url: "https://checkout.stripe.com/fixture",
  status: "open",
  success_url: back,
  cancel_url: back,
  line_items: {
    has_more: false,
    data: [{ price: { id: "price_offer" }, quantity: 1 }],
  },
};
function fixture(rows: object[], subscriptions: object[] = []) {
  const sessions = {
    list: () => rows,
    expire: vi.fn().mockResolvedValue({ status: "expired" }),
    create: vi.fn().mockResolvedValue({ ...open, url: "new" }),
  };
  const client = {
    checkout: { sessions },
    subscriptions: { list: () => subscriptions },
  } as unknown as Stripe;
  return {
    ...sessions,
    run: () => subscriptionCheckout(client, "cus_test", "price_offer", back),
  };
}
describe("subscription Checkout", () => {
  it("reuses only the owner's matching single-unit offer", async () => {
    const test = fixture([open]);
    expect(await test.run()).toBe(open.url);
    expect(test.create).not.toHaveBeenCalled();
    expect(test.expire).not.toHaveBeenCalled();
  });
  it.each([
    [2, "price_offer"],
    [1, "price_other"],
  ])(
    "expires stale quantity %i or price %s before replacement",
    async (quantity, id) => {
      const test = fixture([
        {
          ...open,
          line_items: { has_more: false, data: [{ price: { id }, quantity }] },
        },
      ]);
      expect(await test.run()).toBe("new");
      expect(test.expire).toHaveBeenCalledBefore(test.create);
      expect(test.create.mock.calls[0][1].idempotencyKey).toBe(
        "checkout-cus_test-price_offer-cs_test_offer",
      );
    },
  );
  it("leaves other payment sessions alone and blocks duplicate subscriptions", async () => {
    const test = fixture(
      [
        { ...open, mode: "payment" },
        { ...open, customer: "cus_other" },
      ],
      [{ status: "active" }],
    );
    expect(await test.run()).toBe(back);
    expect(test.expire).not.toHaveBeenCalled();
    expect(test.create).not.toHaveBeenCalled();
  });
  it("closes a remaining open offer when a subscription already exists", async () => {
    const test = fixture([open], [{ status: "active" }]);
    expect(await test.run()).toBe(back);
    expect(test.expire).toHaveBeenCalledOnce();
    expect(test.create).not.toHaveBeenCalled();
  });
  it("does not create another checkout if expiration is uncertain", async () => {
    const test = fixture([{ ...open, line_items: null }]);
    test.expire.mockRejectedValue(new Error("timeout"));
    await expect(test.run()).rejects.toThrow("timeout");
    expect(test.create).not.toHaveBeenCalled();
  });
});
