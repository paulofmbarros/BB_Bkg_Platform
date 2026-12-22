# Security checklist before accepting live bookings

Keep live booking disabled until the release owner records the environment, date, reviewer and evidence for each check. Use synthetic data on protected staging first. Repeat configuration checks on the independent production projects. Never attach credentials, setup keys or guest links to evidence.

## Supabase and administrator access

- [ ] In Authentication, enable [TOTP enrollment and verification](https://supabase.com/docs/guides/auth/auth-mfa/totp). Set a minimum password length of 12 and enable [leaked-password protection](https://supabase.com/docs/guides/auth/password-security). The latter requires Pro or higher. Confirm password creation and recovery reject disallowed passwords.
- [ ] Verify each operator's identity and use dedicated accounts without tenant memberships. Coordinate initial sign-in with each operator. Confirm a second operator can assist with recovery. Require MFA separately for provider dashboard accounts.
- [ ] Back up the database, then release migration `20261013100000_platform_mfa_booking_gate.sql` and the matching application together through the existing pipeline. Schedule a maintenance window. Older clients will lose direct booking creation and password-only platform access when the migration lands. If deployment fails, keep bookings closed and correct the application release. Preserve the database restrictions.
- [ ] Sign in at the workspace root. Choose **Set up authenticator**, enter the private setup key in a TOTP app and verify a six-digit code. Sign out and sign back in to verify the existing factor. Confirm password-only sessions cannot read platform clients or send invitations, and a verified operator can. If a device is lost, suspend the operator, revoke sessions, recheck identity through an independent channel and use trusted Auth administration to reset the factor before supervised re-enrollment.
- [ ] For an existing local development stack, restart Supabase to pick up the TOTP configuration and apply pending local migrations. Run the tests on disposable fixtures with a fresh synthetic operator. Never reuse an enrolled personal account.

## Vercel booking controls

- [ ] Set the correct HTTPS `APP_ORIGIN`, `NEXT_PUBLIC_SUPABASE_URL`, publishable key and server-only `SUPABASE_SERVICE_ROLE_KEY`. Set `LOCAL_DEMO=false`. Confirm the project and every shop domain route through Vercel. Keep staging deployment protection enabled.
- [ ] Verify [BotID](https://vercel.com/docs/botid/get-started) on a deployed shop domain. Confirm a normal browser booking succeeds and a missing or rejected challenge creates no appointment. Check the BotID dashboard for the POST event. The server requires a human verdict for creation. Guest management still uses booking capabilities. Only non-Vercel local demos backed by loopback Supabase skip verification.
- [ ] Configure [Firewall rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) for all shop domains. Start with a fixed window per source IP of 20 POSTs per minute across `/api/booking` and its subpaths and 120 GETs per minute for availability. Watch legitimate shared-network activity in staging, tune thresholds and enforce denial with HTTP 429. Exclude payment webhooks. Verify throttling and recovery after the window. Monitor spikes in denials and failed verification. These suggested thresholds require dashboard configuration. The existing per-shop and email quotas remain in the database.

## Recovery and tenant isolation

Proposed pilot objectives are at most **one hour of lost writes** and **four hours to restore service**. Obtain business approval. Choose a [Supabase backup and point-in-time recovery plan](https://supabase.com/docs/guides/platform/backups) that meets the approved objectives. Daily snapshots alone cannot meet a one-hour objective. Back up Storage objects separately and maintain protected copies of deployment configuration.

- [ ] Restore a protected backup to a separate, access-restricted project. Disable outbound mail, payment processing and scheduled work before connecting the app. Record the recovery timestamp and elapsed time. Compare schema versions, grants, tenant counts, appointments and audit records. Test sign-in, MFA, tenant separation and a synthetic booking. Verify Storage separately. Record discrepancies, remove the temporary copy and repeat quarterly and after material schema changes.
- [ ] On a fresh disposable local stack, follow the seed steps in the Checks workflow and run `npm test` and `npm run db:test`. Run the platform and booking browser tests with the local invitation function available. Never run fixture cleanup against a hosted restore.

### Local exercise on 2026-12-22

A custom-format PostgreSQL dump of the synthetic auth, public, private and extensions schemas was restored transactionally into an empty database in the same disposable cluster. The target reused cluster roles and had btree_gist, pgcrypto and uuid-ossp provisioned in the extensions schema. Source and restored counts matched for 5 users, 2 tenants, 50 appointments, 22 customers, 1 operator and 849 audit events. All 130 database assertions passed on the restored copy. This exercise covers logical database recovery only. Hosted disaster recovery, Storage recovery and the proposed time objectives remain unverified.
