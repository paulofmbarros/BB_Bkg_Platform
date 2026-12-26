import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";

afterEach(() => vi.unstubAllEnvs());
const host = "barbershop-os-staging-example-paulo-s-team1.vercel.app";
const route = "/api/stripe/reconcile";
it.each([
  [host, route, "Bearer fixture", 200],
  [host, route, "Bearer invalid", 404],
  ["shop.example", route, "Bearer fixture", 404],
  [host, "/workspace", "Bearer fixture", 404],
] as const)(
  "checks deployment cron access for %s %s %s",
  async (hostname, path, authorization, status) => {
    vi.stubEnv("APP_ORIGIN", "https://barbershop-os-staging.vercel.app");
    vi.stubEnv("VERCEL_URL", host);
    vi.stubEnv("CRON_SECRET", "fixture");
    const response = await proxy(
      new NextRequest("https://" + hostname + path, {
        headers: { host: hostname, authorization },
      }),
    );
    expect(response.status).toBe(status);
  },
);
