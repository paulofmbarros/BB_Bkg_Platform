import { directory } from "@/modules/billing/queries";
import { ledger, euro, day } from "@/modules/billing/model";
import Link from "next/link";
import { Plus, ArrowUpRight, Store } from "lucide-react";
import { getPlatformClients } from "@/modules/platform/queries";
import { setupSteps } from "@/modules/platform/model";
export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    month?: string;
    plan?: string;
    payment?: string;
  }>;
}) {
  const { clients } = await getPlatformClients();
  const {
    q = "",
    status = "all",
    month = day(new Date().toISOString()).slice(0, 7),
    plan = "",
    payment = "",
  } = await searchParams;
  const { accounts, plans, bills } = await directory();
  const now = new Date().getTime();
  const byShop = Map.groupBy(bills, (i) => i.tenant_id);
  const rows = new Map(
    accounts.map((a) => [
      a.tenant_id,
      {
        ...ledger(a, byShop.get(a.tenant_id) ?? [], month, now),
        account: a,
        package: plans.find((p) => p.code === a.plan)!,
      },
    ]),
  );
  const totals = Array.from(rows.values());
  const active = totals.filter((r) =>
    ["active", "past_due"].includes(r.account.state),
  );
  const stats = [
    [
      "Monthly recurring revenue",
      euro(active.reduce((sum, r) => sum + (r.package.monthly_minor ?? 0), 0)),
    ],
    [
      "Net collections · " + month,
      euro(totals.reduce((sum, r) => sum + r.cash, 0)),
    ],
    [
      "Overdue · all months",
      euro(totals.reduce((sum, r) => sum + r.overdue, 0)),
    ],
    ["Active and past-due contracts", active.length],
    [
      "Trials ending in 7 days",
      accounts.filter(
        (a) =>
          a.state === "trialing" &&
          Date.parse(a.period_end!) >= now &&
          Date.parse(a.period_end!) <= now + 604800000,
      ).length,
    ],
    ["Needs review", totals.filter((r) => r.status === "Review").length],
  ] as const;
  const search = q.trim().toLowerCase();
  const filtered = clients.filter(
    (c) =>
      (!plan || rows.get(c.id)?.account.plan === plan) &&
      (!payment || rows.get(c.id)?.status === payment) &&
      `${c.name} ${c.slug} ${c.members.map((m) => m.email).join(" ")} ${c.invitations.map((i) => i.email).join(" ")}`
        .toLowerCase()
        .includes(search) &&
      (status === "all" || (status === "active" ? c.active : !c.active)),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR BUSINESSES</span>
          <h1>
            Clients<span className="accent-period">.</span>
          </h1>
          <p>
            Bring a new barbershop on board and keep every account in order.
          </p>
        </div>
        <Link className="button primary" href="/admin/clients/new">
          <Plus size={17} />
          Add barbershop
        </Link>
      </div>
      <div className="platform-stats">
        <div>
          <span>Total clients</span>
          <strong>{clients.length}</strong>
        </div>
        <div>
          <span>Access enabled</span>
          <strong>{clients.filter((c) => c.active).length}</strong>
        </div>
        <div>
          <span>Waiting for an owner</span>
          <strong>
            {
              clients.filter(
                (c) =>
                  c.active &&
                  !c.members.some((m) => m.role === "owner" && m.active),
              ).length
            }
          </strong>
        </div>
      </div>
      <div className="platform-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="panel platform-directory">
        <form className="platform-filters">
          <label>
            Search clients
            <input
              name="q"
              defaultValue={q}
              placeholder="Shop name or owner email"
            />
          </label>
          <label>
            Account status
            <select name="status" defaultValue={status}>
              <option value="all">All clients</option>
              <option value="active">Access enabled</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
          <label>
            Invoice month
            <input type="month" name="month" defaultValue={month} />
          </label>
          <label>
            Plan
            <select name="plan" defaultValue={plan}>
              <option value="">All plans</option>
              {plans.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Payment
            <select name="payment" defaultValue={payment}>
              <option value="">All payments</option>
              {[
                "Paid",
                "Pending",
                "Overdue",
                "Review",
                "Void",
                "Credited",
                "Refunded",
                "No invoice",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <button className="button secondary">Search</button>
        </form>
        {filtered.length ? (
          <div className="platform-client-list">
            {filtered.map((c) => {
              const r = rows.get(c.id);
              return (
                <Link
                  href={`/admin/clients/${c.id}`}
                  className="platform-client-row"
                  key={c.id}
                >
                  <span className="platform-shop-icon">
                    <Store size={23} />
                  </span>
                  <div>
                    <h2>{c.name}</h2>
                    {r && (
                      <>
                        <p>
                          <strong>
                            {r.package.label} ·{" "}
                            {r.account.state === "trialing" &&
                            r.account.period_end &&
                            Date.parse(r.account.period_end) <= now
                              ? "trial ended"
                              : r.account.state}{" "}
                            · {r.status}{" "}
                            {r.account.subscription_id &&
                            r.package.monthly_minor
                              ? " · " + euro(r.package.monthly_minor) + "/month"
                              : ""}
                          </strong>{" "}
                          · {euro(r.balance)} outstanding
                        </p>
                        <p>
                          Last paid {r.last ?? "—"} · Period ends{" "}
                          {r.account.period_end
                            ? day(r.account.period_end)
                            : "—"}
                        </p>
                      </>
                    )}
                    <p>
                      {c.members.find((m) => m.role === "owner" && m.active)
                        ?.email ??
                        c.invitations.find(
                          (i) => !i.cancelled_at && !i.accepted_at,
                        )?.email ??
                        "Owner invitation needed"}
                    </p>
                  </div>
                  <div className="platform-client-meta">
                    <span className="status-pill">
                      {c.active ? "Access enabled" : "Suspended"}
                    </span>
                    <small>
                      {setupSteps(c).filter((step) => step.complete).length} of
                      6 setup steps
                    </small>
                  </div>
                  <ArrowUpRight size={19} />
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="quiet-empty">
            {clients.length
              ? "No clients match your search."
              : "Your first client starts here. Add a barbershop to create its workspace."}
          </div>
        )}
      </section>
    </>
  );
}
