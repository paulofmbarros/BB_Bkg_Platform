import { afterEach, expect, it, vi } from "vitest";
import {
  deliverOffer,
  emailConfig,
  offerMessage,
  tokenHash,
} from "../../src/modules/revenue-recovery/email";

const config = {
  from: "offers@shop.example",
  origin: "https://shop.example",
  key: "test",
};
const offer = {
  id: "attempt",
  email: "customer@example.test",
  message: "Opening",
  token: "a".repeat(64),
  bookingLink: "https://shop.example/offer#" + "b".repeat(64),
  locale: "en" as const,
};
afterEach(() => vi.unstubAllEnvs());

it("requires a configured live shop and HTTPS", () => {
  vi.stubEnv("RESEND_API_KEY", config.key);
  vi.stubEnv("RECOVERY_EMAIL_FROM", config.from);
  vi.stubEnv("RECOVERY_EMAIL_TENANT", "one");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
  vi.stubEnv("APP_ORIGIN", config.origin);
  expect(emailConfig("one", false)).toEqual(config);
  expect(emailConfig("one", true)).toBeNull();
  expect(emailConfig("two", false)).toBeNull();
  vi.stubEnv("APP_ORIGIN", "http://shop.example");
  expect(emailConfig("one", false)).toBeNull();
});

it("uses Lisbon local time in English and Portuguese", () => {
  const start = "2027-07-12T14:00:00Z";
  expect(offerMessage("Shop", "Cut", "Rafael", start, "en")).toContain("15:00");
  expect(offerMessage("Shop", "Corte", "Rafael", start, "pt")).toContain(
    "Responda",
  );
});

it("submits a single email with an idempotency key and unsubscribe link", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ id: "mock" }));
  expect(await deliverOffer(config, offer, send)).toEqual({
    state: "accepted",
    provider: "mock",
  });
  const [, init] = send.mock.calls[0];
  expect(init?.headers).toMatchObject({
    "Idempotency-Key": "recovery/attempt",
  });
  const payload = JSON.parse(String(init?.body));
  expect(payload.text).toContain(offer.bookingLink);
  expect(payload.headers["List-Unsubscribe"]).not.toContain(offer.bookingLink);
  expect(payload.to).toEqual([offer.email]);
  expect(payload.text).toContain(
    config.origin + "/unsubscribe?token=" + offer.token,
  );
  expect(payload.headers["List-Unsubscribe-Post"]).toBe(
    "List-Unsubscribe=One-Click",
  );
  expect(tokenHash(offer.token)).not.toBe(offer.token);
});

it("distinguishes rejection from uncertain outcomes", async () => {
  expect(
    (
      await deliverOffer(
        config,
        offer,
        async () => new Response(null, { status: 422 }),
      )
    ).state,
  ).toBe("failed");
  expect(
    (
      await deliverOffer(
        config,
        offer,
        async () => new Response(null, { status: 503 }),
      )
    ).state,
  ).toBe("unknown");
  expect(
    (
      await deliverOffer(config, offer, async () => {
        throw new Error("timeout");
      })
    ).state,
  ).toBe("unknown");
});
