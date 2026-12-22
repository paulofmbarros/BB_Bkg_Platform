# Phase 5.6 — Barbershop subscriptions and feature access

Implemented on the subscription branch. The [release runbook](subscription-release.md) tracks provider configuration and pilot requirements. The platform operator should be able to answer three questions from /admin. What has this shop purchased? What can it use today? Has it paid for the selected billing period?

## 1. Define the offer and preserve existing access

Start with one monthly EUR subscription per tenant. These bundles are working proposals pending commercial approval. Prices remain unset until approved.

| Capability                                               | Essential | Growth | Pro |
| -------------------------------------------------------- | --------- | ------ | --- |
| Workspace, calendar, services, team and customer records | Yes       | Yes    | Yes |
| Online booking, subject to activation                    | Yes       | Yes    | Yes |
| Retention outreach and rebooking                         | —         | Yes    | Yes |
| Deposit and no-show protection                           | —         | Yes    | Yes |
| Revenue recovery and waitlist automation                 | —         | —      | Yes |
| Revenue intelligence and daily brief                     | —         | —      | Yes |

Inventory the actual screens, actions, database functions and jobs for each row before enabling enforcement. Identify shared dependencies such as customer history. Keep common operations available independently of premium analytics.

Create versioned plans with a monthly price, currency, provider price ID and feature list. Assign each subscription a plan version, tenant, provider identifiers, lifecycle state, period boundaries and any scheduled change. Preserve prior versions for existing contracts. Keep dated, tenant-specific overrides with reason, actor and optional expiry. Maintain an audit history of changes.

Snapshot existing permissions and working modules into a non-billable Legacy assignment. Preserve disabled features, demo status, suspension and booking activation. Compare calculated access with current behavior before switching reads. Require explicit enrollment to start billing. New shops retain foundation access for setup and start with booking off.

## 2. Add subscription controls to the platform client page

Extend the existing platform-only workspace and MFA checks. Keep billing controls out of support mode. Shop owners can view their own plan and invoices and use a hosted payment link. Managers, staff, guests and other tenants cannot read billing records or change access.

- **Subscription** shows the plan, monthly fee, dates and scheduled changes. Preview feature and price changes before confirming. Default paid plan changes and cancellations to the next renewal. Show pending changes until confirmed by the provider.
- **Features** shows each plan default, an operator choice of Inherit / Enable / Disable, and the effective result with its reason. Require a reason for exceptions. Allow a temporary trial of one feature without changing the invoice. Reset to Inherit removes the exception.
- **History** records who changed what and when. Keep exceptions visible during plan changes and prompt the operator to review them.

Use a shared tenant access check. Apply plan defaults, then active overrides. Suspension, lifecycle restrictions, release readiness, shop activation, required configuration and user permissions remain binding. For example, enabling booking for a shop cannot open live bookings before release approval.

Review existing feature_entitlements and every direct reader. Keep booking activation distinct from plan eligibility. Enforce access in navigation, server actions, database policies/functions, public endpoints and scheduled jobs. Recheck queued work before execution. Preserve existing appointments, payment reconciliation, refunds and historical data on downgrade. Show the impact before disabling anything with outstanding obligations.

## 3. Track monthly payments in /admin

Add plan, subscription state, period payment status, amount outstanding, last payment and next due date to the directory. Provide month, plan and payment filters, overdue totals and a link from each row to the invoice history. Default to the current Lisbon month, grouped by invoice due date or scheduled collection date. Show the actual service dates for anniversary billing.

Keep subscription state (trialing, active, past due, canceled) separate from invoice settlement. Store tenant, subscription, unique invoice ID, service dates, due date, currency, amounts due/paid/refunded, status, payment timestamp and hosted invoice link. Preserve past months and adjustments.

| Situation                              | Display and action                                            |
| -------------------------------------- | ------------------------------------------------------------- |
| Fully settled                          | Paid with date and amount                                     |
| Open balance                           | Pending or Overdue after the deadline, with remaining balance |
| Collection failed                      | Failed attempt with retry information and payment link        |
| Voided, credited or refunded           | Show the adjustment and resulting balance separately          |
| Trial, complimentary or Legacy         | No payment required                                           |
| Expected invoice missing or sync stale | Needs review with last sync time and reconciliation action    |

Show all relevant invoices when several fall in one month. Flag any overdue balance even if another invoice was paid. Carry prior arrears separately. Never infer payment from an active subscription or an appointment deposit.

## 4. Automate collection and recovery

Propose Stripe Billing with hosted Checkout and a customer portal for payment method updates. Keep platform subscriptions separate from the existing appointment deposit flow, including webhook handling and reconciliation. Map customers to tenants on the server. Enforce one current subscription per tenant and prevent duplicate checkout creation.

Verify webhook signatures, deduplicate event IDs and reconcile against current provider records so late events cannot reverse newer state. Process renewals, failures, retries, refunds, changes and cancellations. Run daily reconciliation and expose sync failures to the operator. If bank transfers are accepted, record settlement against the invoice with reference, date, amount and audit trail.

Proposed launch policy requires operator review for overdue accounts. Notify the owner on failure and flag unresolved balances after seven days. Keep access during review. Never suspend automatically on a failed event. At confirmed cancellation expiry, stop new paid operations and retain owner access to billing and existing commitments. Payment recovery clears billing warnings without undoing manual restrictions.

## 5. Verify and roll out

1. Ship the catalog, Legacy assignments and access comparison in staging. Resolve every unexpected difference before enforcement.
2. Test two shops on different plans, overrides and expiry, direct requests, queued jobs, support mode and booking readiness. Verify that downgrades preserve appointments and refunds.
3. Simulate a renewal, failed collection, late payment, duplicate and reordered events, missing invoice, refund and cancellation in provider test mode. Verify directory totals and month boundaries against invoice history.
4. Pilot with one consenting shop through a billing cycle. Reconcile invoices and access before wider enrollment. If discrepancies arise, pause new enrollment, restore prior access settings and continue recording payments. Review already scheduled charges separately.

Launch decisions include final bundles and EUR prices, tax and invoicing setup, accepted payment methods, trial duration, grace policy and migration terms for existing shops. Defer annual plans, coupons, usage billing and automatic suspension.

## Single-branch delivery plan

Use one feature branch, `codex/phase-5-6-subscriptions`, for all six milestones. Start from updated `main` after confirming it contains the Phase 5.5 work. If Phase 5.5 is still pending, finish its integration before opening the subscription PR. Use six reviewable commit groups and one feature PR. No milestone deploys independently. Follow [delivery](delivery.md) for staging on merge to main, promotion from main to production and synchronization afterwards. Check the promotion diff for unrelated changes.

Ship the complete implementation together. Keep enrollment and enforcement disabled by default, with separate controls for each tenant. Activation is an operator action within the same release. The pilot requires no additional branch or deployment.

### 5.6.1 · Catalog, subscription records and compatibility

- Map each capability in the offer to its existing modules, database readers and scheduled work. Record current behavior for a live shop, a disabled shop, a suspended shop and a demo. Check the latest definitions of functions replaced by successive migrations.
- Add backward-compatible Supabase migrations for plan versions, feature mappings, tenant subscriptions, overrides, invoice records, payment adjustments and provider events. Use integer cents, currency codes, UTC timestamps and a unique current assignment per tenant. Scope provider identifiers by environment. Store pending changes separately from the active assignment.
- Seed draft packages without live price IDs. Backfill Legacy in a repeatable transaction and cover shops created during deployment. Keep original foundation and booking values intact. Restrict writes to approved operations and regenerate database types.

**Exit test.** On clean and upgraded fixtures, every shop has one assignment. Repeating the backfill changes nothing. Cross-shop reads and writes fail. The old application still works with the new schema.

**Recovery.** Leave additive tables in place and keep the original access path active.

### 5.6.2 · Operator workflow and owner visibility

- Extend the existing admin client detail and src/modules/platform queries, actions and model. Add plan selection, upcoming changes, feature overrides, an impact preview and a timeline. Include English and Portuguese labels and mobile layouts.
- Preview the current and proposed price, effective date, affected features, exceptions and open commitments. Reject stale edits if another operator or a provider event changed the subscription. Save local changes and audit entries atomically. Keep provider-dependent actions unavailable until 5.6.5.
- Give owners a read-only subscription summary in workspace settings. Show the next action when payment is due. Keep platform controls and other shops' data inaccessible in support mode and on shop hostnames.

**Exit test.** An operator can grant a time-limited exception, see its reason and restore inheritance. An owner sees only their own summary. A manager cannot call the same billing operation directly. A failed edit leaves no partial change.

**Recovery.** Disable edits and retain read-only history. Reverse incorrect assignments through audited changes.

### 5.6.3 · Access enforcement

- Resolve eligibility on the server and in database operations using one shared rule. Return the decision, reason and next expiry. Recheck access after plan changes, overrides and expiry, including existing sessions.
- Keep the current foundation and booking toggles as operational controls. Require both commercial eligibility and operational permission. An override may change eligibility only. Check availability, booking creation and background work separately from managing existing appointments.
- Compare proposed and current decisions in observation mode before enabling enforcement. Log differences by tenant and capability without customer data. Require zero unexplained differences for Legacy shops.

**Exit test.** Cover all three plans, Legacy, expired exceptions, disabled booking, suspension and cancellation across direct URLs, mutations, database calls and queued work. Verify an existing appointment can still be managed and refunded after a downgrade by an otherwise authorized user.

**Recovery.** Restore the previous access snapshot for affected tenants while keeping role, suspension and release checks active.

### 5.6.4 · Monthly ledger and admin dashboard

- Build the directory filters and invoice drill-down against local billing records first. Use fixtures covering two billing months, different anniversary dates, multiple invoices, credits, refunds and failed attempts. Show last successful sync and the oldest outstanding balance.
- Show current monthly recurring revenue separately from collections. Count recurring monthly charges on active and past-due paid contracts once, after recurring discounts and before tax. Exclude trials, complimentary access, Legacy and one-off charges. Count scheduled cancellations until their effective date.
- Calculate net collections by settlement date less refunds on their refund date. Calculate overdue totals from remaining collectible balances past due. Label these dates clearly so a late payment settles the original invoice and appears in the correct cash month. Include active subscription count and trials ending within seven days.

**Exit test.** A €50 December invoice paid in January clears December arrears and adds €50 to January collections. A €10 February refund reduces February collections by €10. A separate appointment deposit changes none of these figures. Test Lisbon month boundaries and missing provider data.

**Recovery.** Hide unreliable totals and retain the invoice ledger for reconciliation.

### 5.6.5 · Provider integration and operations

- Configure separate test and live products, prices, server credentials, webhook secrets and portal permissions. Validate configuration before enabling checkout. Keep subscription event processing separate from the appointment endpoint under src/app/api/stripe.
- Create checkout and portal sessions for the authenticated owner using the server-side tenant mapping. Prevent double submission and concurrent enrollment. Apply paid access only after verified provider confirmation. Keep Legacy or setup access on abandoned checkout.
- Persist verified events before acknowledging receipt. Retry failed processing, reconcile with provider state and surface unresolved events to the operator. Schedule a protected daily reconciliation job with a last-run indicator and manual retry. Record notification delivery to prevent repeated reminders.
- Exercise renewal, recovery, scheduled plan changes and cancellation in test mode. On failed renewal, notify the owner once, show the balance immediately and flag for review after seven days. Do not silently charge existing shops.

**Exit test.** Invalid signatures fail. Duplicate, delayed and replayed events produce one correct ledger entry and one notification per transition. A missed event is repaired by reconciliation. Existing deposit checkout and refund tests still pass.

**Recovery.** Pause new checkout and changes. Continue webhook intake and reconciliation. Verify scheduled renewals directly with the provider before changing any contract. Application rollback alone cannot stop charges.

### 5.6.6 · Combined release and pilot

- [ ] Record approved bundles, prices, tax treatment, payment methods, owner notification wording, trial terms, cancellation rules and migration consent. Keep unsupported offers unpublished.
- [ ] Run lint, formatting, type checks, unit and integration tests, database assertions, production build and browser tests. Extend tests/integration/platform.test.ts and tests/e2e/platform.spec.ts with separate billing suites for provider and access cases.
- [ ] Attach the access comparison, monthly ledger reconciliation, mobile and desktop screenshots, provider test results and rollback rehearsal to the single feature PR. Use sanitized fixtures.
- [ ] After merge, verify staging health, migration counts, operator MFA, owner isolation, booking and deposit regressions. Simulate a full billing cycle with test credentials. Confirm the scheduler runs and a deliberately missed event is recovered.
- [ ] Promote the complete release through the existing production review. Verify Legacy parity and zero unexpected provider subscriptions before enabling enrollment. Confirm production event delivery and monitoring.
- [ ] Enroll one consenting shop. Compare invoice, payment, feature access and next renewal with provider records through the first renewal. Expand only after balances match and no access discrepancies remain.

**Stop conditions.** Pause rollout immediately for unintended charges, cross-shop exposure, lost booking access or unexplained ledger differences. Isolate affected operations, preserve event history and reconcile before resuming. Keep a compatible webhook receiver running if the application must revert.

**Definition of done.** The operator can identify an unpaid shop, inspect the correct invoice, explain each feature decision and grant or revoke an exception. An owner can settle a balance and see the updated status. Existing shops retain their previous access until enrollment. Record deployment and pilot completion separately.
