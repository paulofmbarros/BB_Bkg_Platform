# Revenue intelligence

Owners and managers can open **Revenue intelligence** to compare a Lisbon calendar day, Monday–Sunday week or month with the immediately preceding period. The current week opens by default. The report includes the whole period, so current-period results can change as appointments are completed. Staff and support sessions cannot view the report.

## How to read the numbers

- **Available hours** add up the overlap of shop opening hours and active team members’ shifts. Overlapping shop and staff breaks are deducted once. Closures and staff leave remove the affected shifts. The clock follows Lisbon daylight saving changes.
- **Booked hours** include confirmed and completed appointments through the end of their cleanup buffers, limited to available time. Cancellations and no-shows contribute zero. Past confirmed visits still count as booked until their outcome is updated.
- **Utilization** divides total booked hours by total available hours. Each hour carries equal weight, even when team members work different shifts.
- **Unused hours** are the difference between available and booked time. They can include short gaps and time already past. Select an upcoming date within the booking window to check actual service availability in Revenue recovery.
- **Revenue per available hour** divides the quoted value of completed services by all available staff hours. Confirmed service value is separate. Deposits, refunds and projected sales are excluded. The app does not verify payment collection.
- **Unavailable rates** appear as a dash when the denominator is zero. Hours display as decimals. Calculations use unrounded time.

For example, 16 booked hours across 24 available staff hours produce 66.7% utilization and eight unused hours. If completed services total €800, revenue per available hour is €33.33.

## Demand by weekday and hour

Choose a day, week or month and select **View report**. The heatmap groups the selected period by Lisbon weekday and hour across the team. It measures observed bookings. It cannot estimate requests that were turned away.

- **Appointment starts** counts each confirmed or completed visit once. Darker cells have more starts relative to the busiest cell. Monthly counts can include four or five occurrences of a weekday. Select a cell to check how many dates had capacity that hour.
- **Utilization** divides total booked staff time within the hour by total available staff time across those dates. A visit from 10:45 to 11:15 with 15 minutes of cleanup adds one start at 10:00, 15 occupied minutes to the 10:00 hour and 30 to the 11:00 hour. A dash means no capacity in this view. Zero means available time went unused.
- **Most starts** and **Most unused time** select the corresponding weekday and hour. Ties show the first weekday and hour, starting Monday. Unused staff time can span several people or dates. Check the daily capacity links for actual openings.

Cancelled and missed visits are excluded. Starts outside the current schedule remain visible in the starts view. Both occurrences of the repeated autumn hour contribute to the same cell and count as one open date.

## Revenue at risk

The live outlook refreshes when you load the report. It covers the remainder of today and the next six Lisbon calendar days even when you select a historical month. These figures describe separate scenarios. Adding them could count a customer and the slot they might fill twice.

- **Flagged booking balance** includes future confirmed appointments with elevated or high attendance risk, a pending required deposit or a due reminder. A €40 booking with two flags and a €10 paid deposit contributes €30 once. Refunds increase the outstanding balance again. A deposit can still be refundable. Open Revenue protection to check individual cases.
- **Unfilled time** uses the most frequently completed eligible service since midnight 90 days ago. Ties and shops without history use alphabetical order. The estimate uses its current price and the booking engine’s schedule, notice and cleanup rules. Empty slots exclude cancelled intervals. Open cancellations count separately only when the original service and start are still available. Duplicate and overlapping released times for the same staff member count once. Expand the daily list to review live availability and matches in Revenue recovery.
- **At-risk customers today** uses the current customer directory segment. Each customer contributes one historical average completed ticket. These customers have no upcoming appointment and last visited 60–119 days ago. Profiles needing review are excluded. Review the customer list before considering outreach.

These are indicators for review. They do not predict losses, trigger messages or change recovered or protected revenue.

## Service mix and staff performance

Select a team member in **Service mix** to recalculate both shares for that person. The staff comparison stays team-wide. Services with visits only in the previous period remain visible for comparison. Names reflect the current service catalogue and roster.

For example, if beard trims account for 10 of 40 completed visits and €150 of €1,000 in completed service value, they represent 25% of visits and 15% of value. The average ticket for a trim is €15. If each trim takes 20 minutes, that works out to €45 per service hour.

- **Average ticket** divides recorded service value by completed visits, including free visits. Service value uses the price saved on each appointment and does not track payments.
- **Value per service hour** uses the recorded duration of completed services, excluding cleanup. Revenue per available hour uses all available staff hours.
- **Attendance** divides completed visits by completed visits plus no-shows. Confirmed and cancelled appointments appear separately and do not enter this calculation. Check the visit counts before comparing staff, especially over short periods.

## Rebooking and retention

Owners and managers can compare a day, week or month with the preceding calendar period. Each customer counts once per period. Multiple completed services on the same Lisbon date count as one visit day.

- **Retention rate** measures how many customers from the preceding period visited again. If 30 of January’s 50 customers visited in February, February retention is 60%. The previous rate compares January with December. A short reporting period can understate loyalty when visits are typically weeks apart.
- **60-day rebooking** measures the share of customers with a completed or upcoming confirmed visit 1–60 calendar days after their last completed visit in the selected period. It uses appointment dates, regardless of when the booking was made or which channel it came from. Cancellations, no-shows and unresolved past bookings do not qualify. Recent periods have less follow-up time and results can change.
- **Average days between visits** averages all gaps between consecutive completed visit days ending in the period. The earlier visit can predate the period. A dash indicates no eligible gaps or no denominator for a rate.
- **New customers** had their first completed visit in the period. **Returning customers** had earlier completed visits, even if they skipped the preceding period.

The customer links always show today’s directory segments. At-risk customers last visited 60–119 days ago and inactive customers last visited at least 120 days ago. Both exclude upcoming bookings and profiles needing review. These are follow-up lists, not confirmed churn.

## Historical limits

Noma uses the current roster, weekly hours and dated exceptions. It has no historical shift snapshots. A change to a weekly schedule or a staff deactivation can change a past period’s denominator. Completed visits outside the current schedule still count toward service value. The report flags booked time outside the schedule and excludes those hours from utilization. Compare periods with similar schedules and check pending outcomes before drawing conclusions.
