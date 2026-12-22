# Subscription release runbook

Use the [single-branch plan](phase-5-6.md) and [existing promotion process](delivery.md). The four migrations dated 20261020 must be applied in order before serving the new application. Keep enrollment disabled on initial deployment. The application requires its existing server-only service credential in both staging and production.

## Check the migration

Run these read-only checks as the database operator. The first result should be zero. Review any non-Legacy or enforced assignment before proceeding.

```sql
select count(*) as missing_accounts
from public.tenants t left join public.billing_accounts a on a.tenant_id=t.id
where a.tenant_id is null;

select plan, state, enforce, count(*)
from public.billing_accounts group by plan, state, enforce;

select a.tenant_id, f.feature, f.enabled
from public.billing_accounts a
join public.feature_entitlements f on f.tenant_id=a.tenant_id
where f.feature in ('foundation','booking') order by 1,2;
```

Compare the final query against a pre-deploy export. Legacy leaves those switches and existing release checks in place. On a synthetic shop, preview a complimentary package under **Admin → Clients → Subscription → Manage plan and features**. Enable enforcement only on the test shop. Confirm the preview against owner navigation, direct access, booking availability and existing appointment management. Test the temporary override and restore Inherit. Confirm history and another shop's unchanged access.

## Prepare Stripe in staging

1. Use a separate billing environment for each deployment. Configure the server-only BILLING_STRIPE_KEY, BILLING_WEBHOOK_SECRET, CRON_SECRET and central APP_ORIGIN. Keep the existing appointment deposit credentials separate. No keys belong in the repository.
2. Configure a dedicated Stripe subscription endpoint at `/api/stripe/subscription`. Subscribe to checkout completion, subscription creation, updates and deletion, invoice finalization, payment, failed collection, voids and charge refunds. Check the [Stripe subscription webhook guide](https://docs.stripe.com/billing/subscriptions/webhooks). API requests use 2024-06-20. Verify responses in test mode before enabling live checkout.
3. Create single-quantity, fixed monthly EUR prices. Restrict the hosted portal to payment methods and invoices. Keep customer-initiated package changes and cancellation disabled there. Review retries, tax handling, invoice details and email settings. Disable automatic cancellation on failed collection for the proposed manual-review policy. The application posts one in-app owner notice per failed invoice. It sends no billing emails itself.
4. After commercial approval, map each unpublished plan in the environment database using a parameterized update. Bind the approved price ID, monthly amount in cents and version code. Check that exactly one row changed. Published versions are frozen. Add a new code for future price changes.

```sql
update public.billing_plans
set price_id = $1, monthly_minor = $2
where code = $3 and code <> 'legacy' and price_id is null
returning code, monthly_minor, currency;
```

5. Enable BILLING_ENROLLMENT with the value `enabled` only after checkout configuration is complete. Select a non-demo staging shop with a test owner and offer checkout. Existing access continues while the owner completes checkout in Brand & business. The enforcement checkbox is independent of payment and takes effect immediately on save.
6. Verify a successful payment, failed renewal, retry, refund, scheduled package change and cancellation against the provider. Exercise [subscription schedules](https://docs.stripe.com/api/subscription_schedules/update) using test prices. Confirm the notice disappears after settlement, and replay events to check deduplication. Use **Reconcile now** after intentionally skipping a test event. Confirm paid totals exclude appointment deposits.

## Operations and rollback

The daily reconciliation endpoint is `GET /api/billing/reconcile` at 05:15 UTC with a bearer CRON_SECRET. Verify the scheduler in each target environment and use an authenticated manual request for preview environments without a scheduler. Check response counts, failed accounts and last successful sync. The current implementation scans each customer's billing history. Monitor job duration and Stripe request volume during the pilot.

Directory monthly figures use Lisbon dates. Invoice month follows the due date or invoice creation date for automatic collection. Net collections use settlement and refund dates. Outstanding and overdue figures include prior periods. Recurring revenue uses the current catalog price for active and past-due contracts. Coupons, discounts, manual bank transfers, credit-note imports, multi-item subscriptions and annual prices are outside the pilot.

For an overdue shop, review the open balance and retry date before contacting the owner. Review failures after seven days. No automatic suspension runs. Check unresolved or mismatched provider data before relying on totals. If checkout began but was abandoned, the owner can resume the same offer. Reconcile any provider-side changes before offering a different contract.

To pause, disable enrollment and leave event intake and reconciliation running. Existing hosted sessions and provider charges must be reviewed separately. Restore the last known access settings from the change history. Turning enforcement off returns the shop to unrestricted Legacy commercial eligibility, so review that impact first. Keep operational suspension and booking controls intact. Preserve provider events, invoice history and audit records. Never roll back by deleting billing tables.

Production requires the usual reviewed promotion. Compare Legacy access again, obtain the pilot shop's agreement and monitor one renewal before expanding enrollment. Keep test and live customer records in separate databases.

## Branch verification

The local test stack used synthetic shops, isolated database and mail services, and mocked Stripe API responses. The migration was exercised on an existing dataset and from a fresh install. Both database runs passed 154 assertions. The application suite passed 103 tests. All 40 browser tests passed, with the six platform tests rerun after final changes. The production build, TypeScript, lint and formatting for changed files passed.

The provider fixture covers invalid signatures, duplicate delivery, current-state reconciliation, a refund, failed collection, notice deduplication, recovery and cancellation. The browser test assigns a complimentary package and confirms that a feature exception persists. These results do not verify Stripe-hosted checkout, provider schedule transitions, live cron execution or a real renewal. Keep those checks open for staging and pilot sign-off.
