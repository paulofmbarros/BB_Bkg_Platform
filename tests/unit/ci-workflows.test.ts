import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const readRepoFile = (relPath: string) =>
  readFileSync(resolve(root, relPath), "utf8");

describe("CI coverage configuration", () => {
  it("declares test:coverage script and exact @vitest/coverage-v8 dependency", () => {
    const pkg = JSON.parse(readRepoFile("package.json")) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.scripts["test:coverage"]).toBe("vitest run --coverage");
    expect(pkg.devDependencies["@vitest/coverage-v8"]).toBe("4.1.11");
  });

  it("configures V8 LCOV coverage output in vitest.config.ts", () => {
    const vitestConfig = readRepoFile("vitest.config.ts");
    expect(vitestConfig).toContain('provider: "v8"');
    expect(vitestConfig).toContain('"lcov"');
    expect(vitestConfig).toContain('reportsDirectory: "coverage"');
    expect(vitestConfig).toContain("src/lib/supabase/database.types.ts");
  });

  it("ignores coverage and zap-reports in .gitignore and .prettierignore", () => {
    for (const ignoreFile of [".gitignore", ".prettierignore"]) {
      const lines = readRepoFile(ignoreFile)
        .split(/\r?\n/)
        .map((line) => line.trim());
      expect(lines).toContain("coverage/");
      expect(lines).toContain("zap-reports/");
    }
  });
});
