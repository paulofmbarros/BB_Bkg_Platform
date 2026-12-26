# CI Quality Gate & Security Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce SonarQube Cloud Quality Gate and Gitleaks secret scanning as blocking PR checks on `main` and `production`, and run non-blocking OWASP ZAP baseline scans in a separate security workflow.

**Architecture:** Extend `.github/workflows/checks.yml` so `Quality checks` generates Vitest LCOV coverage and feeds a dependent `SonarQube analysis` job (reused by `deploy.yml` with `secrets: inherit` to update branch baselines). Create a dedicated `.github/workflows/security.yml` with a fast blocking `Secret scan (Gitleaks)` job on PRs/pushes/schedule and a non-blocking `DAST baseline (OWASP ZAP)` job on `main` pushes/schedule/manual dispatch against the disposable local Next.js + Supabase stack. Pin CI invariants with a Vitest unit test (`tests/unit/ci-workflows.test.ts`).

**Tech Stack:** GitHub Actions (SHA-pinned), SonarQube Cloud (`SonarSource/sonarqube-scan-action@v7.0.0`), Vitest `4.1.11` + `@vitest/coverage-v8@4.1.11`, Gitleaks `v8.30.1` CLI, OWASP ZAP (`ghcr.io/zaproxy/zaproxy:stable`), Next.js `16.3.5`, local Supabase CLI.

**Spec:** [2026-12-26-ci-quality-security-pipeline-design.md](../specs/2026-12-26-ci-quality-security-pipeline-design.md)

## Global Constraints

- Work on a dedicated feature branch `ci/quality-security-pipeline` created from `origin/main` (do not commit to `codex/stripe-production-readiness`; leave `.vscode/settings.json` untracked).
- SonarQube Cloud coordinates: `sonar.organization=paulofmbarros`, `sonar.projectKey=paulofmbarros_BB_Bkg_Platform`, omit `SONAR_HOST_URL`, set `sonar.qualitygate.wait=true` and `sonar.qualitygate.timeout=300`.
- Pin every GitHub Action to a 40-character commit SHA:
  - `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5`
  - `actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444 # v5`
  - `actions/upload-artifact@330a01c490aca151604b8cf639adc76d48f6c5d4 # v5`
  - `actions/download-artifact@634f93cb2916e3fdff6788551b99b062d0335ce0 # v5.0.0`
  - `SonarSource/sonarqube-scan-action@a31c9398be7ace6bbfaf30c0bd5d415f843d45e9 # v7.0.0`
- Every `actions/checkout` step must set `persist-credentials: false`; workflows must declare minimal `permissions: { contents: read }`.
- Both `SonarQube analysis` and `Secret scan (Gitleaks)` must check out with `fetch-depth: 0`.
- Install Gitleaks CLI `v8.30.1` Linux x64 tarball and verify SHA-256 `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb` (do not use `gitleaks/gitleaks-action`).
- Node version `22`; `@vitest/coverage-v8` pinned to `4.1.11` matching `vitest`.
- All created/edited files must pass `npm run format:check`, `npm run lint`, and `npm run typecheck`.

## Review Focus

1. **Missing `SONAR_TOKEN` secret or SonarCloud Automatic Analysis conflict:** `SonarQube analysis` must fail fast with an explicit error when `SONAR_TOKEN` is unset, and `docs/delivery.md` must document disabling SonarCloud Automatic Analysis. (Pinned in Task 2 & Task 4.)
2. **Vitest LCOV report missing or misaligned with `sonar.sources`:** `npm run test:coverage` must generate `coverage/lcov.info` referencing `src/` paths and excluding generated/non-runtime files (`src/lib/supabase/database.types.ts`, CSS, `tests/**`, `scripts/**`). (Pinned in Task 1 & Task 2.)
3. **Gitleaks PR commit range & shallow-clone or fixture false positives:** `security.yml` must use `fetch-depth: 0`, scan `BASE_SHA..HEAD_SHA` on PRs (and full history on push/schedule) with `--redact --exit-code 1`, and `.gitleaks.toml` must avoid breaking on verified synthetic fixtures without weakening secret detection. (Pinned in Task 3.)
4. **OWASP ZAP hanging, leaking local containers, or failing on passive warnings:** `security.yml` must wait on `http://127.0.0.1:3000/api/health`, run `zap-baseline.py` with `--network host`, `-I`, and `.zap/rules.tsv`, skip `pull_request` triggers, and stop both the Next.js process and Supabase under `if: always()`. (Pinned in Task 3.)
5. **`deploy.yml` reusable workflow missing `SONAR_TOKEN` on `main`/`production` pushes:** `deploy.yml` must pass `secrets: inherit` into `uses: ./.github/workflows/checks.yml` so merged commits update SonarCloud branch baselines without crashing on PR-only event fields. (Pinned in Task 2.)

## File Structure

| File                                | Action | Responsibility                                                                                                           |
| ----------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| `package.json`, `package-lock.json` | Modify | Add `@vitest/coverage-v8@4.1.11` devDependency and `test:coverage` script                                                |
| `vitest.config.ts`                  | Modify | Configure V8 coverage provider outputting `coverage/lcov.info` for `src/**`                                              |
| `.gitignore`, `.prettierignore`     | Modify | Ignore generated `coverage/` and `zap-reports/` output                                                                   |
| `sonar-project.properties`          | Create | SonarQube Cloud org, project key, sources/tests, LCOV path, exclusions, Quality Gate wait                                |
| `.github/workflows/checks.yml`      | Modify | Run `test:coverage`, upload LCOV artifact, add `SonarQube analysis` job (`needs: quality`)                               |
| `.github/workflows/deploy.yml`      | Modify | Forward `secrets: inherit` to `./.github/workflows/checks.yml`                                                           |
| `.github/workflows/security.yml`    | Create | `Secret scan (Gitleaks)` (blocking PR/push/schedule) and `DAST baseline (OWASP ZAP)` (non-blocking push/schedule/manual) |
| `.gitleaks.toml`                    | Create | Extend default Gitleaks rules with documented minimal allowlist if needed                                                |
| `.zap/rules.tsv`                    | Create | OWASP ZAP baseline passive scan rule policy (`WARN` defaults, explicit tuning baseline)                                  |
| `tests/unit/ci-workflows.test.ts`   | Create | Unit tests asserting all CI, SonarQube, Gitleaks, and ZAP workflow/config invariants                                     |
| `docs/delivery.md`                  | Modify | Document required checks, `SONAR_TOKEN`, SonarCloud Automatic Analysis off-switch, and security pipeline                 |

---

### Task 1: Branch Setup & Vitest LCOV Coverage

**Files:**

- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `vitest.config.ts`
- Modify: `.gitignore`
- Modify: `.prettierignore`
- Test: `tests/unit/ci-workflows.test.ts`

**Interfaces:**

- Produces: `npm run test:coverage` command that writes `coverage/lcov.info` with `SF:src/...` entries; `vitest.config.ts` `test.coverage` block.

- [ ] **Step 1: Create clean feature branch off `origin/main`**

Run: `git checkout -b ci/quality-security-pipeline origin/main`
Expected: Switched to new branch `ci/quality-security-pipeline` tracking `origin/main`; `.vscode/settings.json` remains untracked and `docs/superpowers/` files remain intact.

- [ ] **Step 2: Write failing coverage configuration test in `tests/unit/ci-workflows.test.ts`**

Create `tests/unit/ci-workflows.test.ts` asserting:

- `package.json` has `scripts["test:coverage"]` equal to `"vitest run --coverage"` and `devDependencies["@vitest/coverage-v8"]` equal to `"4.1.11"`.
- `vitest.config.ts` configures `provider: "v8"`, `reporter` including `"lcov"`, `reportsDirectory: "coverage"`, and excludes `src/lib/supabase/database.types.ts`.
- `.gitignore` and `.prettierignore` both ignore `coverage/` and `zap-reports/`.

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/unit/ci-workflows.test.ts`
Expected: FAIL because `test:coverage`, `@vitest/coverage-v8`, `coverage` config, and ignore entries do not exist yet.

- [ ] **Step 4: Install `@vitest/coverage-v8@4.1.11` and configure Vitest coverage**

1. Run: `npm install --save-dev --save-exact @vitest/coverage-v8@4.1.11`
2. Add `"test:coverage": "vitest run --coverage"` to `package.json` `scripts`.
3. Update `vitest.config.ts` `test` object to add `coverage`:
   - `provider: "v8"`
   - `reporter: ["text", "lcov"]`
   - `reportsDirectory: "coverage"`
   - `include: ["src/**/*.{ts,tsx}"]`
   - `exclude: ["src/lib/supabase/database.types.ts", "src/**/*.d.ts"]`
4. Append `coverage/` and `zap-reports/` to `.gitignore` and `.prettierignore`.

- [ ] **Step 5: Verify test passes and LCOV output is generated**

Run: `npx vitest run tests/unit/ci-workflows.test.ts`
Expected: PASS.

Run: `npx vitest run --coverage tests/unit/ci-workflows.test.ts && test -s coverage/lcov.info`
Expected: PASS and `coverage/lcov.info` exists and is non-empty. (Note: unit tests not requiring local Supabase will still produce `coverage/lcov.info`; if `tests/unit/ci-workflows.test.ts` imports no `src/` file, verify with one existing pure unit test from `tests/unit/` so `SF:src/...` appears in `coverage/lcov.info`.)

- [ ] **Step 6: Commit Task 1**

```bash
git add package.json package-lock.json vitest.config.ts .gitignore .prettierignore tests/unit/ci-workflows.test.ts
git commit -m "ci: configure Vitest LCOV coverage output for SonarQube"
```

---

### Task 2: SonarQube Cloud Config & Blocking Quality Gate in CI / Deploy

**Files:**

- Create: `sonar-project.properties`
- Modify: `.github/workflows/checks.yml`
- Modify: `.github/workflows/deploy.yml`
- Test: `tests/unit/ci-workflows.test.ts`

**Interfaces:**

- Consumes: `npm run test:coverage` and `coverage/lcov.info` from Task 1.
- Produces: Required GitHub check name `SonarQube analysis` in `checks.yml`, `sonar-project.properties`, and `secrets: inherit` forwarding from `deploy.yml`.

- [ ] **Step 1: Add failing SonarQube & `checks.yml`/`deploy.yml` invariant tests to `tests/unit/ci-workflows.test.ts`**

Add assertions checking:

- `sonar-project.properties` contains:
  - `sonar.organization=paulofmbarros`
  - `sonar.projectKey=paulofmbarros_BB_Bkg_Platform`
  - `sonar.sources=src`
  - `sonar.tests=tests`
  - `sonar.javascript.lcov.reportPaths=coverage/lcov.info`
  - `sonar.qualitygate.wait=true`
  - `sonar.qualitygate.timeout=300`
  - exclusions covering `src/lib/supabase/database.types.ts` and `**/*.css`.
- `.github/workflows/checks.yml`:
  - `quality` job runs `npm run test:coverage` and uploads `coverage/lcov.info` as artifact `vitest-coverage-${{ github.run_id }}-${{ github.run_attempt }}` with `retention-days: 1`.
  - Has a `sonarqube` job named `SonarQube analysis` with `needs: quality`, `timeout-minutes: 10`, `fetch-depth: 0`, `persist-credentials: false`, downloads the coverage artifact, checks `test -n "$SONAR_TOKEN"` with a clear error message, and runs `SonarSource/sonarqube-scan-action@a31c9398be7ace6bbfaf30c0bd5d415f843d45e9` without `SONAR_HOST_URL`.
  - Every `uses:` in `checks.yml` (excluding local `./`) is pinned to a 40-hex commit SHA.
- `.github/workflows/deploy.yml`:
  - `checks` job calling `./.github/workflows/checks.yml` includes `secrets: inherit`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/ci-workflows.test.ts`
Expected: FAIL because `sonar-project.properties` does not exist and `checks.yml`/`deploy.yml` are not yet updated.

- [ ] **Step 3: Create `sonar-project.properties`**

Create `sonar-project.properties` with:

- `sonar.organization=paulofmbarros`
- `sonar.projectKey=paulofmbarros_BB_Bkg_Platform`
- `sonar.sources=src`
- `sonar.tests=tests`
- `sonar.sourceEncoding=UTF-8`
- `sonar.javascript.lcov.reportPaths=coverage/lcov.info`
- `sonar.exclusions=src/lib/supabase/database.types.ts,**/*.css`
- `sonar.coverage.exclusions=src/lib/supabase/database.types.ts,**/*.css,src/app/**/layout.tsx,src/app/**/loading.tsx,src/app/**/not-found.tsx,src/app/**/error.tsx`
- `sonar.qualitygate.wait=true`
- `sonar.qualitygate.timeout=300`

- [ ] **Step 4: Update `.github/workflows/checks.yml` and `.github/workflows/deploy.yml`**

1. In `.github/workflows/checks.yml`:
   - In `quality`: replace `run: npm test` with `run: npm run test:coverage`, and add an upload step using `actions/upload-artifact@330a01c490aca151604b8cf639adc76d48f6c5d4 # v5` for `path: coverage/lcov.info`, `name: vitest-coverage-${{ github.run_id }}-${{ github.run_attempt }}`, `if-no-files-found: error`, `retention-days: 1`.
   - Add job `sonarqube`:
     - `name: SonarQube analysis`
     - `needs: quality`
     - `runs-on: ubuntu-latest`
     - `timeout-minutes: 10`
     - Checkout with `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5`, `fetch-depth: 0`, `persist-credentials: false`.
     - Download artifact with `actions/download-artifact@634f93cb2916e3fdff6788551b99b062d0335ce0 # v5.0.0` into `path: coverage`.
     - Verify `SONAR_TOKEN` step (`env: { SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }} }`): if empty, print instructions to set repo secret `SONAR_TOKEN` and disable SonarCloud Automatic Analysis, then `exit 1`.
     - Run `SonarSource/sonarqube-scan-action@a31c9398be7ace6bbfaf30c0bd5d415f843d45e9 # v7.0.0` with `env: { SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }} }`.
2. In `.github/workflows/deploy.yml`:
   - Under `jobs.checks`, add `secrets: inherit`.

- [ ] **Step 5: Run tests to verify Task 2 passes**

Run: `npx vitest run tests/unit/ci-workflows.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit Task 2**

```bash
git add sonar-project.properties .github/workflows/checks.yml .github/workflows/deploy.yml tests/unit/ci-workflows.test.ts
git commit -m "ci: enforce SonarQube Cloud quality gate with coverage"
```

---

### Task 3: Separate Security Pipeline (Gitleaks Blocking + OWASP ZAP Non-Blocking)

**Files:**

- Create: `.github/workflows/security.yml`
- Create: `.gitleaks.toml`
- Create: `.zap/rules.tsv`
- Test: `tests/unit/ci-workflows.test.ts`

**Interfaces:**

- Produces: Required GitHub check name `Secret scan (Gitleaks)` and non-blocking job `DAST baseline (OWASP ZAP)` in `.github/workflows/security.yml`, plus `.gitleaks.toml` and `.zap/rules.tsv`.

- [ ] **Step 1: Add failing security workflow & config invariant tests to `tests/unit/ci-workflows.test.ts`**

Add assertions checking:

- `.github/workflows/security.yml`:
  - Declares `permissions: { contents: read }`.
  - Triggers on `pull_request` (`[main, production]`), `push` (`[main]`), `schedule` (`cron: "17 4 * * *"`), and `workflow_dispatch`.
  - Every `uses:` is pinned to a 40-hex commit SHA and every `actions/checkout` sets `persist-credentials: false`.
  - `gitleaks` job is named `Secret scan (Gitleaks)`, uses `fetch-depth: 0`, pins Gitleaks `8.30.1` with SHA-256 `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`, passes `--redact` and `--exit-code 1`, and scopes PR runs to `${{ github.event.pull_request.base.sha }}^..${{ github.event.pull_request.head.sha }}` (or `base..head` safely via `git merge-base`).
  - `zap_baseline` job is named `DAST baseline (OWASP ZAP)`, has `if: github.event_name != 'pull_request'`, waits for `http://127.0.0.1:3000/api/health`, copies `.zap/rules.tsv` into `zap-reports/rules.tsv`, runs `ghcr.io/zaproxy/zaproxy:stable` `zap-baseline.py` with `--network host`, `-I`, and `-c rules.tsv` (no `-t` TTY flag), uploads reports via `actions/upload-artifact` (`retention-days: 14`), writes Markdown report to `$GITHUB_STEP_SUMMARY`, and stops both the app server and Supabase under `if: always()`.
- `.gitleaks.toml` extends default rules (`useDefault = true`).
- `.zap/rules.tsv` exists and contains valid tab-separated `<rule-id>\t<WARN|IGNORE|FAIL>\t<description>` entries.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/ci-workflows.test.ts`
Expected: FAIL because `security.yml`, `.gitleaks.toml`, and `.zap/rules.tsv` do not exist yet.

- [ ] **Step 3: Create `.gitleaks.toml` and `.zap/rules.tsv`**

1. Create `.gitleaks.toml`:
   - Set `[extend] useDefault = true` so all built-in Gitleaks detectors stay active.
   - Add a minimal `[allowlist]` ignoring only generated lock/build/report artifacts (`package-lock.json`, `coverage/**`, `playwright-report/**`, `test-results/**`) and verified synthetic `.example` test fixtures only if needed after inspection (do not blanket-exclude `src/` or `scripts/`).
2. Create `.zap/rules.tsv`:
   - Document ZAP baseline policy (`WARN` default via `-I` flag so passive alerts surface in `$GITHUB_STEP_SUMMARY` and HTML/JSON artifacts without failing builds). Include explicit commented/baseline entries for expected local-HTTP findings (e.g., `10035` Strict-Transport-Security Header Not Set over `http://127.0.0.1:3000` set to `IGNORE` on loopback HTTP, while keeping CSP/cookie/XSS/header checks at `WARN`).

- [ ] **Step 4: Create `.github/workflows/security.yml`**

Create `.github/workflows/security.yml` with:

- `name: Security`
- `on:` `pull_request` (`branches: [main, production]`), `push` (`branches: [main]`), `schedule` (`- cron: "17 4 * * *"`), `workflow_dispatch`.
- `permissions: { contents: read }`
- `concurrency:` `group: security-${{ github.ref }}`, `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`
- **Job `gitleaks`** (`name: Secret scan (Gitleaks)`, `runs-on: ubuntu-latest`, `timeout-minutes: 10`):
  - Checkout with `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5`, `fetch-depth: 0`, `persist-credentials: false`.
  - Download `gitleaks_8.30.1_linux_x64.tar.gz`, verify SHA-256 `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`, extract `gitleaks` to `/usr/local/bin/gitleaks` (or `$RUNNER_TEMP/gitleaks`).
  - Run Gitleaks:
    - On `pull_request`: compute `BASE_SHA` via `git merge-base "$PR_BASE_SHA" "$PR_HEAD_SHA"` and run `gitleaks git --config=.gitleaks.toml --log-opts="${BASE_SHA}..${PR_HEAD_SHA}" --redact --verbose --exit-code 1`.
    - Otherwise (`push`, `schedule`, `workflow_dispatch`): run `gitleaks git --config=.gitleaks.toml --redact --verbose --exit-code 1`.
- **Job `zap_baseline`** (`name: DAST baseline (OWASP ZAP)`, `if: github.event_name != 'pull_request'`, `runs-on: ubuntu-latest`, `timeout-minutes: 25`):
  - Checkout with `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5`, `persist-credentials: false`.
  - Setup Node 22 with `actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444 # v5`, `cache: npm`.
  - `npm ci`, `npm run db:start`, seed local fixtures (`node scripts/configure-local.mjs`, `npm run demo:users`, `npm run demo:bookings`, `npm run demo:history`, `npm run demo:segments`), `npm run build`.
  - Start production server (`npm run start > /tmp/zap-app.log 2>&1 & echo $! > /tmp/zap-app.pid`) and poll `http://127.0.0.1:3000/api/health` for HTTP `200` (up to 60s).
  - Create writable report directory `mkdir -p zap-reports && cp .zap/rules.tsv zap-reports/rules.tsv && chmod 777 zap-reports`, then run:
    `docker run --rm --network host -v "$PWD/zap-reports:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t http://127.0.0.1:3000 -c rules.tsv -I -r zap-report.html -w zap-report.md -J zap-report.json`
  - Append `zap-reports/zap-report.md` to `$GITHUB_STEP_SUMMARY` (`if: always()`).
  - Upload `zap-reports/` via `actions/upload-artifact@330a01c490aca151604b8cf639adc76d48f6c5d4 # v5` (`name: zap-baseline-${{ github.run_id }}`, `retention-days: 14`, `if: always()`).
  - Cleanup step (`if: always()`): kill `/tmp/zap-app.pid` if running and run `npx supabase stop --no-backup || true`.

- [ ] **Step 5: Run tests to verify Task 3 passes**

Run: `npx vitest run tests/unit/ci-workflows.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit Task 3**

```bash
git add .github/workflows/security.yml .gitleaks.toml .zap/rules.tsv tests/unit/ci-workflows.test.ts
git commit -m "ci: add separate security pipeline with Gitleaks and OWASP ZAP"
```

---

### Task 4: Delivery Documentation & Full Local Verification

**Files:**

- Modify: `docs/delivery.md`

**Interfaces:**

- Consumes: Final check names (`Quality checks`, `SonarQube analysis`, `Secret scan (Gitleaks)`, `DAST baseline (OWASP ZAP)`) from Tasks 2 and 3.

- [ ] **Step 1: Update `docs/delivery.md`**

Update [docs/delivery.md](../../delivery.md) to document:

1. Updated PR validation flow: `Quality checks` (with Vitest LCOV coverage) → `SonarQube analysis` (enforcing Quality Gate) in `checks.yml`, plus `Secret scan (Gitleaks)` in `security.yml`.
2. Separate `Security` workflow (`security.yml`): blocking Gitleaks on PRs/pushes/schedule and non-blocking OWASP ZAP baseline on `main` pushes, daily `04:17 UTC` schedule, and manual dispatch against the disposable local build (explaining why hosted staging is excluded).
3. Required repository secret `SONAR_TOKEN` and the one-time SonarQube Cloud setting (disable **Automatic Analysis** for `paulofmbarros_BB_Bkg_Platform`).
4. Updated branch protection list for `main` and `production`: `Quality checks`, `SonarQube analysis`, and `Secret scan (Gitleaks)` required before merge.

- [ ] **Step 2: Format all changed files and run full local verification suite**

Run:

```bash
npx prettier --write docs/delivery.md docs/superpowers/specs/2026-12-26-ci-quality-security-pipeline-design.md docs/superpowers/plans/2026-12-26-ci-quality-security-pipeline.md .github/workflows/checks.yml .github/workflows/deploy.yml .github/workflows/security.yml package.json vitest.config.ts tests/unit/ci-workflows.test.ts
npm run format:check
npm run lint
npm run typecheck
npx vitest run tests/unit/ci-workflows.test.ts
```

Expected: All commands exit 0 with zero errors or warnings.

- [ ] **Step 3: Commit Task 4 (and spec/plan docs)**

```bash
git add docs/delivery.md docs/superpowers/specs/2026-12-26-ci-quality-security-pipeline-design.md docs/superpowers/plans/2026-12-26-ci-quality-security-pipeline.md
git commit -m "docs: document SonarQube gate and security pipeline protections"
```

---

## Rollout Checklist (After PR Is Opened)

1. In **SonarQube Cloud** (`paulofmbarros_BB_Bkg_Platform` → _Administration → Analysis Method_): turn **off** Automatic Analysis and generate a token.
2. In **GitHub → Settings → Secrets and variables → Actions**: add repository secret `SONAR_TOKEN`.
3. Push `ci/quality-security-pipeline` and open a PR into `main`; verify `Quality checks`, `SonarQube analysis`, and `Secret scan (Gitleaks)` all run and pass.
4. In **GitHub → Settings → Branches** (for both `main` and `production`): add **`SonarQube analysis`** and **`Secret scan (Gitleaks)`** alongside `Quality checks` under _Require status checks to pass before merging_.
5. After merging into `main`, verify `DAST baseline (OWASP ZAP)` runs in Actions and review its Markdown summary + HTML artifact to tune `.zap/rules.tsv` as needed.
