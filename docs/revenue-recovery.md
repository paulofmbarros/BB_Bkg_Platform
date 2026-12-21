# Revenue recovery

Owners and managers can keep a consent-aware waitlist, see which future cancellations match those requests, record an external customer contact and book an accepted offer into the exact released time. The workflow provides attributable evidence for pilot evaluation; it does not prove that the capacity would otherwise have remained empty.

## Empty slots

Open Revenue recovery, choose a service and date, then select **Check availability**. The first view uses tomorrow in Lisbon and the first active service by name. Managers can scan today through 90 days ahead. Each scan shows one possible schedule per eligible team member. It does not reserve appointments or contact customers.

The scan uses the booking engine for opening hours, staff schedules, breaks, exceptions, advance notice, existing appointments and cleanup buffers. It also excludes any overlap with a cancelled appointment and its buffer, even without a waitlist match. For each person it takes the earliest finishing option, then the next option starting at or after cleanup ends. The displayed end time is the service end.

Three available €28 haircuts represent €84 in potential service value. This assumes every slot fills at list price. Different services can use the same time, so never add separate scans together. The estimate does not affect attributed bookings or recovered value.

## Customer recommendations

Expand an empty or cancelled time in the selected service and day to see up to three recommendations. Select a name to review the customer profile. The cancellation action queue below the scan still lists explicit waitlist requests across dates. Its counts and attribution exclude history-only suggestions.

The scan checks live availability, current email consent with a recorded opt-in, retained customer status and upcoming bookings. It skips records needing review, including possible duplicates and unresolved visits, and anyone who cancelled at the same time. An unexpired request for this service restricts matching to the requested dates and staff. Multiple qualifying requests count once. Without a request, a customer needs a completed visit for the service and a typical interval that makes them due or nearly due by the slot date.

| Signal                                                      |   Points |
| ----------------------------------------------------------- | -------: |
| Matching waitlist request                                   |       50 |
| Explicitly requested this barber                            |        5 |
| Due by the selected date, or due soon                       | 20 or 10 |
| Majority of completed visits used this service              |       10 |
| Usual barber, weekday and four-hour period for this service |   5 each |

The interval is the median gap between distinct completed visit days across services. The existing rebooking lead time is 20% of that interval rounded to whole days, bounded to 2–7 days. Each usual preference requires a strict majority. Time periods begin at midnight, 04:00, 08:00 and so on in Lisbon. Equal scores sort by customer ID. Points indicate priority, never a probability or a revenue forecast. Recommendations are recalculated on a fresh scan and do not send messages or reserve slots.

## Waitlist and matching

A waitlist request uses an existing retained customer profile, one active service, a date window within the next 90 days and an optional preferred team member. The customer must have current marketing consent backed by a recorded consent event. Withdrawing consent immediately removes the request from the match queue even though its audit history remains.

Matches are deterministic and explainable. A future cancelled appointment appears when its service and local date match the request and its staff member matches the optional preference. The released interval disappears when any non-cancelled appointment overlaps it. Noma does not use an opaque score, inferred customer preference or financial characteristic.

## Manager-approved email offers

Expand a recommended time, select **Preview email** beside one customer, review the shop-language message, confirm approval and select **Send offer**. Customers can confirm via a private link or reply to the sender mailbox. There is no automatic broadcast or slot reservation. Demo shops and unconfigured environments allow previews only.

The server checks the current recommendation and consent again under the scheduling lock and obtains the recipient from the shop's customer record. A change of email address clears marketing consent. An accepted, pending or uncertain email blocks another automated offer for the same customer and time, and any automated offer to that customer at the shop for 24 hours. Recorded manual cancellation contacts also block those sends. A rejected request can be retried after correction. The last ten attempts appear under **Recent email offers**. Check uncertain or interrupted attempts with the provider before taking further action. Acceptance does not establish inbox delivery. There is no bounce webhook or automatic retry.

For one live pilot shop, set server-only `RECOVERY_EMAIL_TENANT` to its slug, `RECOVERY_EMAIL_FROM` to a verified, monitored sender address and `RESEND_API_KEY` to a sending key. Leave these unset in staging. The server requires `SUPABASE_SERVICE_ROLE_KEY` and an HTTPS `APP_ORIGIN` with no trailing slash. Keep the central `/unsubscribe` route accessible without sign-in. Exclude its query strings from logs. A GET displays a confirmation and a POST withdraws marketing consent for that business. The database stores only a hash of the random link token. A subsequent opt-in supersedes old links.

## Customer self-service

New offers require a verified public shop domain. The delivery server selects the verified primary domain when available. Ensure it serves the shop over HTTPS and disable email link rewriting that strips URL fragments. Previously sent emails remain reply-only.

Open the private offer link to review the service, barber, address, time in Lisbon, duration, current price and deposit terms. No sign-in is required. Anyone with the link can confirm the offered time, so keep it private. The link expires 24 hours after issue or 30 minutes before the start, whichever comes first. The booking and unsubscribe tokens are independent.

Opening the page never holds the slot. **Confirm appointment** rechecks the exact terms, shop access, availability, consent, customer status and any applicable waitlist request. If another customer booked first, the recipient can browse other times. If terms changed, reopen the link to review them. A successful confirmation opens the regular private management page for deposit payment, changes or cancellation. Save that management link. Reopening the original offer cannot retrieve the receipt or make a second booking.

Recent email offers marks conversions for both empty times and cancellations. For a waitlisted cancellation the transaction also links the appointment to the recovery action. Empty-slot bookings close matching waitlist requests without increasing cancellation recovery totals.

## Contact and booking attribution

Managers can send an offer in Noma or record the exact message they sent through an external channel. Provider acceptance for a matching waitlisted cancellation automatically records the recovery action. The recovery action preserves the consent evidence, cancelled source appointment, actor and timestamp.

For a reply by email, the manager confirms the customer accepted the exact time. The database reuses the existing tenant scheduling lock, current service price and duration, authoritative availability engine and idempotent owner-rebooking request. The new appointment is linked atomically to the recovery action and the waitlist request is closed as booked. If another booking has taken any part of the released interval, confirmation fails safely.

## Monthly results

Select **Appointment month** and **View month** to compare that month with the five preceding calendar months. The default is the current month in Lisbon. Bars share one scale across all six months and three categories. The appointment date determines the month, including for deposits. Later refunds, outcome corrections and rescheduling can change earlier figures.

- **Recovered value** counts the quoted price of completed appointments matching the exact time, service and staff member offered through cancellation recovery or an empty-slot email. An appointment linked to both a waitlist and an email counts once.
- **Protected value** uses the shop-wide protection ledger. Only paid deposits retained after a no-show or late cancellation count, net of refunds. The deposit count can include appointments outside the outreach workflow.
- **Influenced value** counts the quoted price of other completed appointments linked to retention outreach or a recovery offer that moved to another slot. A recovered visit cannot also be influenced.

Attributed bookings include all outcomes of linked appointments. Confirmed value is displayed separately until completion. A cancelled or missed visit contributes no service value. Quoted prices are not evidence of payment or incremental revenue. The cancellation queue below the report shows current openings and matches alongside lifetime contact and booking counts. The separate availability scan estimates future capacity and never contributes to monthly totals.

## Security and deliberate limits

Waitlist rows, recovery actions, opportunities and summary reporting are manager-only and tenant-scoped through RLS and authorized database transactions. Staff, other tenants, anonymous callers and platform support mode cannot read or mutate the workflow. All waitlist and recovery evidence changes are audited.

Noma does not yet capture fine-grained weekday/time preferences or prove incremental lift. The manager chooses whom to contact when several customers match one released time; after the first booking, all other matches for that interval disappear.

Before a live pilot, verify real delivery, bounce handling and unsubscribe links, review the meaning of marketing consent for waitlist notifications, add trusted-edge abuse controls, and define an experiment or counterfactual for claims that revenue was truly recovered.

## Verification

The integration workflow creates evidenced consent and a waitlist request, cancels a real future appointment, verifies deterministic matching and tenant/role isolation, records external contact evidence, books the exact released time and confirms idempotent attribution and conservative reporting. The browser accessibility regression includes the recovery dashboard. TypeScript, lint, the production build and the full unit/integration suite remain release checks.
