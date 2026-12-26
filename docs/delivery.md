# GitHub delivery workflow

Feature branches open pull requests into `main`. The **Checks** workflow runs two sequential required jobs: **Quality checks** (lint, formatting, typecheck, unit/integration tests with V8 LCOV coverage, database assertions, a production build and browser tests against a disposable local Supabase stack) followed by **SonarQube analysis** (which uploads `coverage/lcov.info` to SonarQube Cloud and fails the job whenever the Quality Gate fails). Browser tests in CI start the production server after the build, refuse to reuse an existing server, and allow 15 seconds for assertions. This avoids compiling routes during browser assertions. Local browser tests continue to use the development server. Pull requests do not receive hosted deployment credentials or deploy anything.

The separate **Security** workflow (`.github/workflows/security.yml`) runs **Secret scan (Gitleaks)** on every pull request into `main` or `production` (scanning the PR commit range with `--redact --exit-code 1`), on pushes to `main`, and on a daily schedule. It also runs a non-blocking **DAST baseline (OWASP ZAP)** passive scan on pushes to `main`, daily at `04:17 UTC`, and on manual dispatch against the same disposable local production build (`http://127.0.0.1:3000`). Hosted staging is intentionally not scanned by ZAP because staging sits behind Vercel Deployment Protection, BotID and WAF rate limiting; ZAP findings are published to the workflow summary and uploaded as HTML/JSON/Markdown artifacts for 14 days and tuned via `.zap/rules.tsv`.

A merged PR into `main` triggers the Deploy workflow. It verifies that the triggering commit belongs to a merged PR, repeats validation for the merged code, builds using the staging Vercel settings, applies pending migrations to the staging database, and deploys the built application. A health request verifies database connectivity. Deployments are serialized per environment; active deployment jobs are not cancelled midway through migrations.

To release, open a PR from `main` into `production`. Other source branches are rejected. After review and merge, the same pipeline targets the GitHub `production` environment and waits for the configured deployment reviewer. After a production release, merge `production` back into `main` through a PR so the branches remain synchronized for the next release. Production settings must be enabled, distinct from staging, and have required environment reviewers. No production resources are provisioned by the workflow itself.

## GitHub environments

Each environment owns these variables:

| Variable               | Meaning                                    |
| ---------------------- | ------------------------------------------ |
| `DEPLOY_ENABLED`       | Must be `true`; production starts disabled |
| `SUPABASE_PROJECT_REF` | Database project for this environment      |
| `VERCEL_PROJECT_ID`    | Dedicated Vercel project                   |
| `VERCEL_ORG_ID`        | Owning Vercel team                         |
| `APP_ORIGIN`           | Stable HTTPS workspace address             |

Each environment owns two encrypted secrets: `SUPABASE_ACCESS_TOKEN` for migrations and `VERCEL_TOKEN` for building/deploying its Vercel project. Never use repository-wide production secrets. The Vercel staging token is scoped to `paulo-s-team1` and expires 11 December 2026; replace it before expiry. Team scope is required by the current [Vercel CLI project-token limitation](https://github.com/vercel/vercel/issues/17506), and grants access to every project in that team. It is stored only in GitHub's staging environment. Use a separate production token and consider a separate Vercel team for credential isolation. Limit Supabase management access as far as the provider supports and rotate it when membership or access changes.

The Supabase management credential is used for migrations and deploying/configuring the owner invitation Edge Function. It is not sent to Vercel or loaded into the application build. Vercel settings are checked against the selected database and workspace before migrations. The Next.js runtime uses the publishable key and a server-only service-role key for platform support mode. The support client is constructed only after the caller's session passes the active platform-administrator check. The separate invitation function uses Supabase's built-in privileged credentials after the same role check; see `platform-administration.md` for required runtime, Auth redirect and email settings.

Staging permits deployments only from `main`; production only from `production`. Production uses `paulofmbarros` as its environment approver. GitHub allows this reviewer to approve a deployment they initiated. Production PR approval is separate: GitHub does not allow an author to approve their own PR, so a second collaborator must review a release authored by Paulo.

## Code quality and security secrets

CI-based SonarQube Cloud analysis (`paulofmbarros` / `paulofmbarros_BB_Bkg_Platform`, configured in `sonar-project.properties`) uses a single repository-level Actions secret named `SONAR_TOKEN`. Before enabling CI analysis, turn **off** Automatic Analysis in SonarQube Cloud (_Administration → Analysis Method_) so it does not conflict with the GitHub Actions scanner. The **Deploy** workflow forwards `SONAR_TOKEN` to **Checks** via `secrets: inherit` so merged commits on `main` and `production` also update SonarQube Cloud's branch baselines.

Gitleaks installs a SHA-256-verified open-source CLI release binary (`v8.30.1`) with `.gitleaks.toml` and requires no license key or external secret.

## Release protections and limits

Branch protections require passing **Quality checks**, **SonarQube analysis**, and **Secret scan (Gitleaks)**, resolved conversations and a PR; force pushes and branch deletion are denied, including for administrators. **DAST baseline (OWASP ZAP)** is intentionally excluded from branch protections so passive scan warnings do not block routine merges while `.zap/rules.tsv` is tuned. Production additionally requires one approving PR review and dismisses stale reviews. Main requires checks and a PR, with no mandatory independent review so solo development can proceed.

`vercel.json` disables Vercel's automatic Git deployments. GitHub Actions is the deployment authority. Its `--prod` flag selects the stable alias within the chosen Vercel project; it does not turn the dedicated staging project into the real production environment.

Production remains disabled until a separate database, Vercel project, domain, environment secrets and application settings are provisioned and verified. The production branch initially contains the already-deployed application baseline, not a live production release. Complete the customer-facing release prerequisites in `staging.md` before enabling real bookings.

Deployments apply migrations without seed data or resets. Make migrations compatible with the currently deployed application: the database changes before the new app is published. If a deployment fails after migrations, do not reset the database; repair forward or use a reviewed recovery plan. Rolling back Vercel does not roll back the schema.

Bootstrap configuration and the first staging pipeline run are tracked in the implementation PR. Do not treat committed workflow files alone as proof that deployment credentials or protections are active.

## Free staging database keep-alive

The **Supabase keep-alive** workflow queries the staging database at 02:17, 08:17, 14:17 and 20:17 UTC each day. It calls the same `get_public_shop` RPC as `/api/health`, using `healthcheck.invalid` so the query returns `null` without returning shop or customer data. It is read-only, uses a publishable key, and does not require application dependencies, a service-role key, a Vercel token or database changes. Transient network, rate-limit and server failures receive up to three attempts; persistent errors fail the workflow without logging credentials or response data.

To activate:

1. In GitHub **Settings → Environments → staging**, retain the existing `SUPABASE_PROJECT_REF` variable (`atliuoyvxnpetqhwfakm`) and add an environment secret named `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Copy the project's `sb_publishable_…` key from Supabase's API keys settings; do not use a service-role or secret key.
2. Merge the workflow and script into `main`, the default branch. GitHub scheduled workflows only run from the default branch, and this job is additionally restricted to `main` and the staging environment.
3. Under **Actions → Supabase keep-alive → Run workflow**, select `main` and confirm the database-check job succeeds. Check scheduled runs for failures thereafter.

For a manual check with the hosted project reference and publishable key already set in your shell, run `npm run db:keepalive`. The script constructs the hosted Supabase URL from the reference and does not load the local `.env.local` file.

This is a best-effort development workaround. Supabase says a few daily user database requests are typically sufficient, but does not guarantee a threshold. GitHub can delay scheduled jobs; in public repositories it disables schedules after 60 days without repository activity. Use Supabase Pro when uninterrupted availability is required. See [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) and [GitHub scheduled workflow behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
