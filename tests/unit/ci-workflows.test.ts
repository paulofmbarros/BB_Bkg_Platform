import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const readRepoFile = (relPath: string) =>
  readFileSync(resolve(root, relPath), "utf8");

function getExternalActionRefs(workflowYaml: string): string[] {
  return [...workflowYaml.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)]
    .map((match) => match[1])
    .filter((ref) => !ref.startsWith("./"));
}

function assertAllActionsPinnedToFullSha(workflowYaml: string) {
  const refs = getExternalActionRefs(workflowYaml);
  expect(refs.length).toBeGreaterThan(0);
  for (const ref of refs) {
    expect(ref).toMatch(/^[^@]+@[0-9a-f]{40}$/);
  }
}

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

describe("SonarQube Cloud pipeline", () => {
  it("configures sonar-project.properties with Cloud coordinates, LCOV path, exclusions, and Quality Gate wait", () => {
    const props = readRepoFile("sonar-project.properties");
    const lines = props
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));

    expect(lines).toContain("sonar.organization=paulofmbarros");
    expect(lines).toContain("sonar.projectKey=paulofmbarros_BB_Bkg_Platform");
    expect(lines).toContain("sonar.sources=src");
    expect(lines).toContain("sonar.tests=tests");
    expect(lines).toContain("sonar.javascript.lcov.reportPaths=coverage/lcov.info");
    expect(lines).toContain("sonar.qualitygate.wait=true");
    expect(lines).toContain("sonar.qualitygate.timeout=300");

    const exclusions = lines.find((line) =>
      line.startsWith("sonar.exclusions="),
    );
    expect(exclusions).toContain("src/lib/supabase/database.types.ts");
    expect(exclusions).toContain("**/*.css");
  });

  it("runs Vitest coverage and enforces SonarQube analysis in checks.yml", () => {
    const checks = readRepoFile(".github/workflows/checks.yml");
    assertAllActionsPinnedToFullSha(checks);

    expect(checks).toContain("run: npm run test:coverage");
    expect(checks).toContain("path: coverage/lcov.info");
    expect(checks).toContain(
      "name: vitest-coverage-${{ github.run_id }}-${{ github.run_attempt }}",
    );
    expect(checks).toContain("retention-days: 1");

    expect(checks).toContain("sonarqube:");
    expect(checks).toContain("name: SonarQube analysis");
    expect(checks).toContain("needs: quality");
    expect(checks).toContain("timeout-minutes: 10");
    expect(checks).toContain("fetch-depth: 0");
    expect(checks).toContain("persist-credentials: false");
    expect(checks).toContain(
      "SonarSource/sonarqube-scan-action@a31c9398be7ace6bbfaf30c0bd5d415f843d45e9",
    );
    expect(checks).toContain('test -n "$SONAR_TOKEN"');
    expect(checks).not.toContain("SONAR_HOST_URL");
  });

  it("forwards secrets to checks.yml from deploy.yml so branch baselines update", () => {
    const deploy = readRepoFile(".github/workflows/deploy.yml");
    assertAllActionsPinnedToFullSha(deploy);
    expect(deploy).toMatch(
      /uses:\s*\.\/\.github\/workflows\/checks\.yml[\s\S]*?secrets:\s*inherit/,
    );
  });
});
