# Revenue intelligence

Owners and managers can open **Revenue intelligence** to compare a Lisbon calendar day, Monday–Sunday week or month with the immediately preceding period. The current week opens by default. The report includes the whole period, so current-period results can change as appointments are completed. Staff and support sessions cannot view the report.

## Actionable daily brief

Open the workspace overview to see **Today’s priorities**. Owners and managers see one suggestion per category. Staff and support sessions keep their existing overview. The agenda follows the Lisbon calendar day. Priorities look ahead 24 hours, including tomorrow morning when appropriate.

1. Review the earliest confirmed booking with a pending deposit or due reminder and the earliest uncontacted waitlist match. The sooner deadline comes first. The waitlist window closes 30 minutes before the appointment. A booking with two flags appears once.
2. Check the refund due for the earliest affected visit. The amount excludes previous refunds.
3. Record the oldest confirmed visit that has ended without an outcome. The overview count also includes ongoing visits, which are excluded from this action.
4. Review the rebooking list for customers near or past their usual return date.

For example, a 10:15 opening has a 09:45 contact cutoff. It appears before a 10:00 appointment needing a reminder. Follow the link to the highlighted record and confirm the action there. Opening the brief sends no messages and changes no bookings or payments. Reload the overview to see the next eligible item. Waitlist and rebooking values can overlap and should be considered separately.

## How to read the numbers

- **Available hours** add up the overlap of shop opening hours and active team members’ shifts. Overlapping shop and staff breaks are deducted once. Closures and staff leave remove the affected shifts. The clock follows Lisbon daylight saving changes.
- **Booked hours** include confirmed and completed appointments through the end of their cleanup buffers, limited to available time. Cancellations and no-shows contribute zero. Past confirmed visits still count as booked until their outcome is updated.
- **Utilization** divides total booked hours by total available hours. Each hour carries equal weight, even when team members work different shifts.
- **Unused hours** are the difference between available and booked time. They can include short gaps and time already past. Select an upcoming date within the booking window to check actual service availability in Revenue recovery.
- **Revenue per available hour** divides the quoted value of completed services by all available staff hours. Confirmed service value is separate. Deposits, refunds and projected sales are excluded. The app does not verify payment collection.
- **Unavailable rates** appear as a dash when the denominator is zero. Hours display as decimals. Calculations use unrounded time.

For example, 16 booked hours across 24 available staff hours produce 66.7% utilization and eight unused hours. If completed services total €800, revenue per available hour is €33.33.

## Monthly break-even

Choose **View month** from a day or week, or run a monthly report. Owners and managers can save costs separately for each shop and month. New months start without a target. Enter fixed costs in euros and variable costs as a percentage of sales, using the same basis as the appointment prices. Avoid counting a cost twice.

For example, €2,400 in fixed costs and 20% variable costs leave €0.80 per euro to cover fixed costs. The monthly target is €2,400 ÷ 0.80 = €3,000, rounded up to the nearest cent. After 60 completed visits worth €1,800, the shop has reached 60% of its target. The remaining €1,200 requires about 40 more visits at the €30 average ticket. With nine scheduled working days left, aim for five visits per day.

Only completed services contribute. The estimate measures service value, not collected payments or accounting profit. Confirmed visits are shown separately in the capacity report. A zero target has no progress percentage. Without a positive ticket the visit estimate is unavailable. Daily targets count each date with scheduled capacity once, including today and fully booked days. They do not guarantee that enough slots remain.

## Demand by weekday and hour

Choose a day, week or month and select **View report**. The heatmap groups the selected period by Lisbon weekday and hour across the team. It measures observed bookings. It cannot estimate requests that were turned away.

- **Appointment starts** counts each confirmed or completed visit once. Darker cells have more starts relative to the busiest cell. Monthly counts can include four or five occurrences of a weekday. Select a cell to check how many dates had capacity that hour.
- **Utilization** divides total booked staff time within the hour by total available staff time across those dates. A visit from 10:45 to 11:15 with 15 minutes of cleanup adds one start at 10:00, 15 occupied minutes to the 10:00 hour and 30 to the 11:00 hour. A dash means no capacity in this view. Zero means available time went unused.
- **Most starts** and **Most unused time** select the corresponding weekday and hour. Ties show the first weekday and hour, starting Monday. Unused staff time can span several people or dates. Check the daily capacity links for actual openings.

Cancelled and missed visits are excluded. Starts outside the current schedule remain visible in the starts view. Both occurrences of the repeated autumn hour contribute to the same cell and count as one open date.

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
