import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    env: loadEnv("test", process.cwd(), ""),
    testTimeout: 15000,
    fileParallelism: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      reportsDirectory: "coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/lib/supabase/database.types.ts", "src/**/*.d.ts"],
    },
  },
});
