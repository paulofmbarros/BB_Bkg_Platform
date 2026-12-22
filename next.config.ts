import type { NextConfig } from "next";

const config: NextConfig = {
  // Prefer host routing when available. Prebuilt deployments get a unique CI ID.
  deploymentId: process.env.NEXT_DEPLOYMENT_ID || process.env.APP_DEPLOYMENT_ID,
  poweredByHeader: false,
  devIndicators: false,
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};
export default config;
