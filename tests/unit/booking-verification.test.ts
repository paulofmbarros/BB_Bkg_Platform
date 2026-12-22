import { afterEach, expect, it, vi } from "vitest";
import { verifiedBookingRequest } from "../../src/modules/bookings/verification";
const check = vi.hoisted(() => vi.fn());
vi.mock("botid/server", () => ({ checkBotId: check }));
afterEach(() => {
  vi.unstubAllEnvs();
  check.mockReset();
});
it("requires a human verdict even with demo settings on Vercel", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("LOCAL_DEMO", "true");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
  for (const verdict of [
    { isBot: true },
    { isHuman: true, isBot: false, bypassed: true },
    { isHuman: true, isBot: false, isVerifiedBot: true },
    {},
  ]) {
    check.mockResolvedValueOnce(verdict);
    expect(await verifiedBookingRequest()).toBe(false);
  }
  check.mockRejectedValueOnce(new Error("offline"));
  expect(await verifiedBookingRequest()).toBe(false);
  check.mockResolvedValueOnce({ isHuman: true, isBot: false, bypassed: false });
  expect(await verifiedBookingRequest()).toBe(true);
});
