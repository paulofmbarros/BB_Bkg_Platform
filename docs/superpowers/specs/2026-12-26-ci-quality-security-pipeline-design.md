# CI Quality Gate & Security Pipeline Design

**Date:** 2026-12-26
**Status:** Approved
**Target branch:** New feature branch off `origin/main` (`ci/quality-security-pipeline`)

## Intent & Why

Ensure code quality and prevent credential leaks before code can merge into `main` or `production`, while introducing dynamic application security testing (OWASP ZAP) in a separate security pipeline so routine PR merges stay fast and deterministic.

## Goals

1. Run CI-based SonarQube Cloud analysis with Vitest LCOV coverage on PRs to `main`/`production` and on merged pushes via `deploy.yml`, failing the job whenever the SonarQube Quality Gate fails.
2. Run Gitleaks secret scanning in a dedicated `security.yml` workflow on every PR (blocking merge), on `main` pushes, and on a daily schedule.
3. Run OWASP ZAP baseline (passive) scans in `security.yml` on `main` pushes, daily schedule, and manual dispatch against the disposable local production build (non-blocking, with Actions summary + downloadable artifacts).
4. Document the new required status checks and one-time SonarCloud / GitHub branch protection setup in `docs/delivery.md`.

## Non-Goals & Anti-Goals

- Do not run active or unauthenticated ZAP scans against hosted staging (`barbershop-os-staging.vercel.app`), which sits behind Vercel Deployment Protection, BotID, and rate limiting.
- Do not depend on GitHub Advanced Security (paid on private repos) for SARIF/Code Scanning UI.
- Do not add hosted deployment secrets to PR workflows.
- Do not commit `.vscode/settings.json` (leave untracked).

## Global Constraints

- **SonarQube Cloud:** `sonar.organization=paulofmbarros`, `sonar.projectKey=paulofmbarros_BB_Bkg_Platform`; omit `SONAR_HOST_URL` (defaults to SonarCloud); require `sonar.qualitygate.wait=true` and `sonar.qualitygate.timeout=300`.
- **CI Security Posture:** Pin every GitHub Action to a full 40-character commit SHA, set `persist-credentials: false` on every `actions/checkout`, and declare minimal `permissions: { contents: read }`.
- **Git History Depth:** Both SonarQube and Gitleaks checkouts must use `fetch-depth: 0`.
- **Runtime & Tooling:** Node `22`, Vitest `4.1.11` with `@vitest/coverage-v8@4.1.11`, Prettier-clean formatting across all added/edited files.
- **Gitleaks Licensing:** Install the pinned open-source Gitleaks CLI release binary (`v8.30.1`, SHA-256 verified) rather than `gitleaks/gitleaks-action` to avoid organization license-key restrictions.

## Approaches Considered

- **Approach A (Selected):** Blocking `Quality checks` + `SonarQube analysis` in `checks.yml`; separate `security.yml` with blocking `Secret scan (Gitleaks)` on PRs and non-blocking `DAST baseline (OWASP ZAP)` on `main` pushes / nightly schedule / manual dispatch against the local disposable stack.
- **Approach B (Rejected):** Make OWASP ZAP a blocking PR check. Adds 3–5 minutes per PR and creates false-positive merge friction before baseline rules are tuned.
- **Approach C (Rejected):** Defer OWASP ZAP entirely. Loses immediate baseline DAST visibility in the separate security pipeline.

## Architecture & Key Decisions

- **Code quality (`checks.yml` + `deploy.yml`):**
  - `Quality checks` runs `npm run test:coverage` (emitting `coverage/lcov.info`) and uploads it as a short-lived workflow artifact.
  - `SonarQube analysis` (`needs: quality`) checks out with `fetch-depth: 0`, downloads `coverage/lcov.info`, verifies `SONAR_TOKEN` is configured, and runs `SonarSource/sonarqube-scan-action` (`v7.0.0`, SHA-pinned) reading `sonar-project.properties`.
  - `deploy.yml` passes `secrets: inherit` to `uses: ./.github/workflows/checks.yml` so merges to `main` and `production` also update SonarCloud branch baselines.
- **Security (`security.yml`):**
  - `Secret scan (Gitleaks)` runs on `pull_request` (`main`, `production`), `push` (`main`), daily `schedule`, and `workflow_dispatch`. Uses `.gitleaks.toml` and scans the PR commit range (`base..head`) on PRs or full history on pushes/schedules, exiting non-zero on findings with `--redact`.
  - `DAST baseline (OWASP ZAP)` runs on `push` (`main`), daily `schedule` (`17 4 * * *`), and `workflow_dispatch` (never on `pull_request`). Boots local disposable Supabase + fixtures + `next build` + `next start`, waits for `http://127.0.0.1:3000/api/health`, runs `ghcr.io/zaproxy/zaproxy:stable` `zap-baseline.py` with `--network host`, `-I` (warn-only), and `.zap/rules.tsv`, appends the Markdown report to `$GITHUB_STEP_SUMMARY`, uploads HTML/JSON/Markdown artifacts (14-day retention), and always tears down the server and Supabase.
- **Branch Protection Enforcement (Manual UI Setup):**
  1. Disable **Automatic Analysis** in SonarQube Cloud for `paulofmbarros_BB_Bkg_Platform` and generate a token.
  2. Add repository secret `SONAR_TOKEN` in GitHub Actions settings.
  3. After the first PR reports the new check names, add `SonarQube analysis` and `Secret scan (Gitleaks)` alongside `Quality checks` as required status checks on `main` and `production`.
