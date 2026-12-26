# Stripe operations and rollout

## Release boundary

This build accepts sandbox keys only. Connect requires the exact staging application origin, staging Supabase URL and the shop's mapped Portuguese account. A database flag cannot activate live Stripe. The production branch, live credentials, bank accounts and live event destinations are outside this release.

## Activation and shutdown

An authorized database operator manages `public.payment_controls`. The app has read access only. Both the `global` row and the tenant UUID row must exist, be unpaused and explicitly permit the same capability. No rows are seeded. Use a change ticket in each reason. Review changes in `private.payment_control_history`. Never grant browser roles access to either table.

| Capability  | What it permits                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------- |
| billing     | Subscription enrollment, plan changes, cancellation and portal access. Existing enrollment checks also apply. |
| onboarding  | Hosted Connect onboarding and the fixed staging pilot exercise                                                |
| deposits    | New and resumed partial-price bookings through Checkout                                                       |
| prepayments | New and resumed 100% bookings through Checkout                                                                |
| refunds     | Stripe refunds against the original merchant and remaining balance                                            |

Pause by setting the affected scope's paused field to true or turning off individual capabilities. Remove the row to return to default deny. For a deployment-wide stop set STRIPE_EMERGENCY_STOP=1 and redeploy. Keep reconciliation, event delivery and access to Stripe support available. These switches do not cancel already issued Stripe URLs, existing subscriptions, automatic payouts or in-flight requests. Close outstanding unpaid sessions in Revenue protection. For a serious incident, disable the affected provider operation in Stripe, review subscriptions and arrange manual customer support before closing portal access.

## Monitoring and recovery

- Owners open Revenue protection to see recent transactions, alerts and provider event references. Alerts are in-app only. A decline leaves an open session available to retry. Close unpaid Checkout to expire it before starting a replacement.
- Review restricted accounts and failed payouts in Stripe. Check requirements and bank details with the owner through Stripe. Avoid automatic payout retries.
- For a dispute, match the event resource in Stripe, check evidence deadlines and respond in the Dashboard. Never issue a parallel refund. Treat lost disputes as chargebacks separately from refunds. Payment history shows gross captures and refunds, not bank settlement or net income.
- The protected Connect destination listens for Checkout completion, expiry, asynchronous success and failure, charge refunds, failed intents, refund updates and failures, account updates, payout paid and failed, and dispute creation, update, closure and funds movement. Keep its signing secret only in the staging Edge secret store. Rotate independently of the platform and subscription secrets. Rotate the shared platform secret in both relay and application together.
- Check Workbench for non-2xx deliveries. Correct configuration, resend the original event, then reconcile in the owner panel. Event IDs deduplicate history. Verify tenant, account, appointment, EUR, captured amount and cumulative successful refunds. Investigate discrepancies without overwriting payment evidence. Preserve provider references and exclude booking links, card data and credentials from incident reports.
- The authenticated GET /api/stripe/reconcile checks up to 15 pending or paid bookings per run, oldest review first, at 05:35 UTC. Monitor non-2xx results, reviewed_at lag, review_error, payment_events and the separate billing job. Increase worker capacity before scale. Use the owner action for immediate retries. Reconciliation never automatically charges or refunds.
- For rollback pause new operations, retain webhook handling, restore the previous compatible build through the reviewed release workflow and recheck all pending records. Do not revert to an ungated payment build while credentials remain configured. Preserve schema, history and idempotency records.

## After go-live

Launch with all payment controls off. Before enabling live payments require a separately approved live adapter with independent account mappings, credentials, signing secrets, origins, destinations, product prices and environment checks. Verify administrator MFA, rate limits, restoration from backups, alert ownership, webhook delivery, legal terms and refund handling. Review a release diff for sandbox-only controls and test data. Never copy sandbox account IDs to live.

Enable one capability for one approved internal shop at a time. Verify reconciliation and payout settlement, then expand to one to three consenting shops. Review disputes, outstanding refunds, payout failures and delivery errors before each expansion. Pause on merchant mismatch, duplicate capture or unexplained balance differences. Record the decision, operator, scope and recovery results.
