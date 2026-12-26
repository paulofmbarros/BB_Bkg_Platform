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

  it("ignores coverage and zap-reports in .gitignore, .prettierignore, and eslint.config.mjs", () => {
    for (const ignoreFile of [".gitignore", ".prettierignore"]) {
      const lines = readRepoFile(ignoreFile)
        .split(/\r?\n/)
        .map((line) => line.trim());
      expect(lines).toContain("coverage/");
      expect(lines).toContain("zap-reports/");
    }
    const eslintConfig = readRepoFile("eslint.config.mjs");
    expect(eslintConfig).toContain('"coverage/**"');
    expect(eslintConfig).toContain('"zap-reports/**"');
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
    expect(lines).toContain(
      "sonar.javascript.lcov.reportPaths=coverage/lcov.info",
    );
    expect(lines).toContain("sonar.qualitygate.wait=true");
    expect(lines).toContain("sonar.qualitygate.timeout=300");

    const exclusions = lines.find((line) =>
      line.startsWith("sonar.exclusions="),
    );
    expect(exclusions).toContain("src/lib/supabase/database.types.ts");
    expect(exclusions).toContain("**/*.css");

    const coverageExclusions = lines.find((line) =>
      line.startsWith("sonar.coverage.exclusions="),
    );
    expect(coverageExclusions).toContain("src/components/**");
    expect(coverageExclusions).toContain("src/app/**/page.tsx");
    expect(coverageExclusions).toContain("src/modules/**/actions.ts");
    expect(coverageExclusions).toContain("src/modules/**/queries.ts");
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

describe("Security pipeline (Gitleaks and OWASP ZAP)", () => {
  it("pins actions, permissions, triggers, and Gitleaks binary verification in security.yml", () => {
    const security = readRepoFile(".github/workflows/security.yml");
    assertAllActionsPinnedToFullSha(security);

    expect(security).toMatch(/permissions:\s*\n\s*contents:\s*read/);
    expect(security).toContain("pull_request:");
    expect(security).toContain("branches: [main, production]");
    expect(security).toContain("push:");
    expect(security).toContain("branches: [main]");
    expect(security).toContain('cron: "17 4 * * *"');
    expect(security).toContain("workflow_dispatch:");

    const checkoutCount = (security.match(/actions\/checkout@/g) ?? []).length;
    const persistFalseCount = (
      security.match(/persist-credentials:\s*false/g) ?? []
    ).length;
    expect(checkoutCount).toBeGreaterThanOrEqual(2);
    expect(persistFalseCount).toBe(checkoutCount);

    expect(security).toContain("name: Secret scan (Gitleaks)");
    expect(security).toContain("fetch-depth: 0");
    expect(security).toContain("8.30.1");
    expect(security).toContain(
      "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
    );
    expect(security).toContain("--redact");
    expect(security).toContain("--exit-code 1");
    expect(security).toContain("git merge-base");
  });

  it("runs OWASP ZAP baseline only off-PR against disposable local stack with cleanup and reports", () => {
    const security = readRepoFile(".github/workflows/security.yml");

    expect(security).toContain("name: DAST baseline (OWASP ZAP)");
    expect(security).toContain("if: github.event_name != 'pull_request'");
    expect(security).toContain(
      "./node_modules/.bin/next start --hostname 127.0.0.1",
    );
    expect(security).not.toContain("npm run start");
    expect(security).toContain("http://127.0.0.1:3000/api/health");
    expect(security).toContain("cp .zap/rules.tsv zap-reports/rules.tsv");
    expect(security).toContain("ghcr.io/zaproxy/zaproxy:stable");
    expect(security).toContain("--network host");
    expect(security).toContain("zap-baseline.py");
    expect(security).toContain("-c rules.tsv");
    expect(security).toContain(" -I ");
    expect(security).not.toMatch(/docker run[^\n]*\s-t\s/);
    expect(security).toContain("GITHUB_STEP_SUMMARY");
    expect(security).toContain("retention-days: 14");
    expect(security).toMatch(
      /Stop local server and disposable database[\s\S]*?if:\s*always\(\)[\s\S]*?\/tmp\/zap-app\.pid[\s\S]*?npx supabase stop --no-backup/,
    );
  });

  it("extends default rules in .gitleaks.toml", () => {
    const gitleaksConfig = readRepoFile(".gitleaks.toml");
    expect(gitleaksConfig).toContain("[extend]");
    expect(gitleaksConfig).toContain("useDefault = true");
  });

  it("defines valid tab-separated rules in .zap/rules.tsv", () => {
    const rules = readRepoFile(".zap/rules.tsv");
    const entries = rules
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith("#"));
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry).toMatch(/^\d+\t(WARN|IGNORE|FAIL)\t.+$/);
    }
  });
});
