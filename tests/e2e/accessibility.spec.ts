import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { addDays } from "../../src/modules/bookings/types";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("owner screens and customer page meet automated WCAG AA checks", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("owner@porto-gentlemen.example");
  await page.getByLabel("Password", { exact: true }).fill("PortoDemo!2026");
  await page.getByRole("button", { name: "Sign in to your workspace" }).click();
  await expect(page).toHaveURL("/workspace/porto-gentlemen");
  for (const path of [
    "/workspace/porto-gentlemen",
    "/workspace/porto-gentlemen/services",
    "/workspace/porto-gentlemen/hours",
    "/workspace/porto-gentlemen/revenue-protection",
    "/workspace/porto-gentlemen/revenue-intelligence",
    "/workspace/porto-gentlemen/revenue-recovery",
    "/preview/porto-gentlemen",
  ]) {
    await page.goto(path);
    await page
      .locator(path.startsWith("/preview") ? ".shop-page" : ".main-content")
      .waitFor();
    if (path.endsWith("/revenue-intelligence")) {
      const report = page.getByRole("region", { name: "Revenue intelligence" });
      const retention = page.getByRole("region", {
        name: "Rebooking and retention",
      });
      await expect(
        retention.getByRole("heading", { name: "60-day rebooking" }),
      ).toBeVisible();
      await expect(
        retention.getByRole("link", { name: /At risk/ }),
      ).toHaveAttribute("href", /customers\?segment=at_risk$/);
      const daily = page.getByRole("region", { name: "Daily capacity" });
      await expect(daily.locator("tbody tr")).toHaveCount(7);
      await report.getByLabel("Period").selectOption("month");
      await report.getByLabel("Date", { exact: true }).fill("2028-02-14");
      await report.getByRole("button", { name: "View report" }).click();
      await expect(daily.locator("tbody tr")).toHaveCount(29);
      const costs = page.getByRole("region", { name: "Monthly break-even" });
      const project = readFileSync("supabase/config.toml", "utf8").match(
        /^project_id = "([a-zA-Z0-9_-]+)"/m,
      )?.[1];
      if (!project) throw new Error("Local test project required");
      await expect(costs.getByLabel("Fixed costs (€)")).toHaveValue("");
      try {
        await costs.getByLabel("Fixed costs (€)").fill("2400,00");
        await costs.getByLabel("Variable costs (%)").fill("20");
        await costs.getByRole("button", { name: "Save costs" }).click();
        await expect(costs.getByText("Costs saved.")).toBeVisible();
        await expect(costs.getByRole("article").first()).toContainText(
          "€3,000",
        );
        await page.reload();
        await expect(costs.getByLabel("Fixed costs (€)")).toHaveValue("2400");
      } finally {
        execFileSync("docker", [
          "exec",
          `supabase_db_${project}`,
          "psql",
          "-U",
          "postgres",
          "-c",
          "delete from public.monthly_costs where tenant_id='11111111-1111-4111-8111-111111111111' and month_start='2028-02-01' and fixed_minor=240000 and variable_bps=2000",
        ]);
      }
      const mix = page.getByRole("region", { name: "Service mix" });
      const staffFilter = mix.getByRole("combobox", {
        name: "Filter services by team member",
      });
      await staffFilter.selectOption({ index: 1 });
      await expect(staffFilter).not.toHaveValue("");
      await expect(
        page
          .getByRole("region", { name: "Staff performance" })
          .getByText("Attendance", { exact: true })
          .first(),
      ).toBeVisible();
      const demand = page.getByRole("region", {
        name: "Demand by weekday and hour",
      });
      await expect(
        demand.getByRole("table", { name: "Appointment starts" }),
      ).toBeVisible();
      await demand
        .getByRole("button", { name: "Utilization", exact: true })
        .click();
      const grid = demand.getByRole("table", { name: "Utilization" });
      const cell = grid.getByRole("button").first();
      await cell.click();
      await expect(cell).toHaveAttribute("aria-pressed", "true");
      await expect(demand.getByText("Days open")).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(
        report.getByRole("heading", { name: "Revenue per available hour" }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await report.getByLabel("Period").selectOption("day");
      await report.getByRole("button", { name: "View report" }).click();
      await expect(daily.locator("tbody tr")).toHaveCount(1);
      await expect(staffFilter).toHaveValue("");
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    if (path.endsWith("/revenue-recovery")) {
      const capacity = page.getByRole("region", { name: "Empty slots" });
      const date = capacity.getByLabel("Date");
      const firstDay = await date.inputValue();
      for (let offset = 0; offset < 7; offset++) {
        await expect(
          capacity.getByText(
            /potential service value|No empty slots for this service and date/,
          ),
        ).toBeVisible();
        if (await capacity.locator(".customer-matches").count()) break;
        const day = addDays(firstDay, offset + 1);
        await date.fill(day);
        await capacity
          .getByRole("button", { name: "Check availability" })
          .click();
        await expect(page).toHaveURL(new RegExp("day=" + day));
      }
      const match = capacity.locator(".customer-matches").first();
      const group = match.locator("xpath=ancestor::details[1]");
      if (
        (await group.count()) &&
        !(await group.evaluate((node) => node.hasAttribute("open")))
      )
        await group.locator(":scope > summary").click();
      await match.locator("summary").click();
      await expect(
        match.getByText(/No eligible customers|\/100/).first(),
      ).toBeVisible();
    }
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
      path,
    ).toEqual([]);
    if (path.endsWith("/revenue-recovery")) {
      const capacity = page.getByRole("region", { name: "Empty slots" });
      const dashboard = page.getByRole("region", { name: "Monthly results" });
      await expect(dashboard.locator("tbody tr")).toHaveCount(6);
      await dashboard.getByLabel("Appointment month").fill("2025-11");
      await dashboard.getByRole("button", { name: "View month" }).click();
      await expect(page).toHaveURL(/month=2025-11/);
      await expect(
        dashboard.getByRole("heading", { name: /Nov 2025/ }),
      ).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.setViewportSize({ width: 1440, height: 1000 });
      const date = capacity.getByLabel("Date");
      const lastDay = await date.getAttribute("max");
      await date.fill(lastDay!);
      await capacity
        .getByRole("button", { name: "Check availability" })
        .click();
      await expect(page).toHaveURL(new RegExp("day=" + lastDay));
      await expect(date).toHaveValue(lastDay!);
      await expect(dashboard.getByLabel("Appointment month")).toHaveValue(
        "2025-11",
      );
      await expect(
        capacity.getByText(
          /potential service value|No empty slots for this service and date/,
        ),
      ).toBeVisible();
    }
    if (path === "/workspace/porto-gentlemen") {
      await expect(
        page.getByRole("heading", {
          name: /Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/,
        }),
      ).toBeVisible();
      await expect(page.getByText("Completed-service value")).toBeVisible();
      await expect(page.getByText("not collected revenue")).toBeVisible();
    }
  }
});
