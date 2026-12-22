"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  ChartColumn,
  CalendarDays,
  Scissors,
  UsersRound,
  Clock3,
  Palette,
  ArrowUpRight,
  Menu,
  X,
  LogOut,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { signOut } from "@/modules/identity/actions";
import { initials } from "@/lib/format";
import { useTranslations } from "@/i18n/provider";

export function Navigation({
  slug,
  name,
  role,
  email,
  access,
  supportMode = false,
}: {
  slug: string;
  name: string;
  role: string;
  email: string;
  access: string[];
  supportMode?: boolean;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  useEffect(() => {
    function focusRecord() {
      const id = window.location.hash.slice(1);
      if (!/^(visit|match)-/.test(id)) return;
      document.getElementById(id)?.focus({ preventScroll: true });
    }
    focusRecord();
    window.addEventListener("hashchange", focusRecord);
    return () => window.removeEventListener("hashchange", focusRecord);
  }, [pathname]);
  const [open, setOpen] = useState(false);
  const [pendingPath, setPendingPath] = useState("");
  const base = `/workspace/${slug}`;
  const links = [
    { path: "", label: t("Overview"), icon: LayoutDashboard },
    { path: "/calendar", label: t("Calendar"), icon: CalendarDays },
    ...(role !== "staff" && !supportMode
      ? [
          {
            path: "/revenue-protection",
            label: t("Revenue protection"),
            icon: ShieldCheck,
          },
          {
            path: "/revenue-recovery",
            label: t("Revenue recovery"),
            icon: RefreshCw,
          },
          {
            path: "/revenue-intelligence",
            label: t("Revenue intelligence"),
            icon: ChartColumn,
          },
        ]
      : []),
    { path: "/customers", label: t("Customers"), icon: UsersRound },
    { path: "/services", label: t("Services"), icon: Scissors },
    { path: "/team", label: t("Team"), icon: UsersRound },
    { path: "/hours", label: t("Opening hours"), icon: Clock3 },
    { path: "/settings", label: t("Brand & business"), icon: Palette },
  ]
    .filter(
      ({ path }) =>
        !path.startsWith("/revenue-") || access.includes(path.slice(9)),
    )
    .filter(({ path }) => !supportMode || path !== "/customers");
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeMenu = () => drawer.current?.close();

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 701px)");
    const onResize = () => {
      if (desktop.matches && drawer.current?.open) {
        closeMenu();
        document
          .querySelector<HTMLElement>(".sidebar [aria-current=page]")
          ?.focus();
      }
    };
    desktop.addEventListener("change", onResize);
    return () => desktop.removeEventListener("change", onResize);
  }, []);

  useEffect(() => {
    closeMenu();
  }, [pathname]);

  const contents = (
    <>
      <div className="business-switch">
        <div className="shop-monogram">{initials(name)}</div>
        <div>
          <strong>{name}</strong>
          <span>
            {supportMode
              ? t("Platform support")
              : role === "staff"
                ? t("Team workspace")
                : t("Business workspace")}
          </span>
        </div>
      </div>
      <p className="nav-label">{t("YOUR BUSINESS")}</p>
      <nav aria-label={t("Main navigation")}>
        {links.map(({ path, label, icon: Icon }) => (
          <Link
            key={path}
            onClick={closeMenu}
            onNavigate={() => setPendingPath(`${base}${path}`)}
            href={`${base}${path}`}
            prefetch={false}
            aria-busy={
              pendingPath === `${base}${path}` && pathname !== `${base}${path}`
            }
            aria-current={
              (path ? pathname.startsWith(base + path) : pathname === base)
                ? "page"
                : undefined
            }
            className={`nav-link ${(path ? pathname.startsWith(base + path) : pathname === base) ? "active" : ""}`}
          >
            <Icon size={18} aria-hidden="true" />
            {label}
            {pendingPath === `${base}${path}` &&
              pathname !== `${base}${path}` && (
                <span className="nav-progress" aria-hidden="true" />
              )}
          </Link>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="preview-note">
          <span className="eyebrow">{t("MADE TO FEEL LIKE YOU")}</span>
          <p>{t("Your shop. Your own experience.")}</p>
          <Link
            href={`/preview/${slug}`}
            target="_blank"
            onClick={closeMenu}
            prefetch={false}
          >
            {t("Preview your page")} <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className="user-row">
          <span className="user-avatar">{email[0]?.toUpperCase()}</span>
          <div>
            <strong>
              {supportMode
                ? "Platform administrator"
                : role === "owner"
                  ? t("Business owner")
                  : role === "manager"
                    ? t("Manager")
                    : t("Staff member")}
            </strong>
            <span title={email}>{email}</span>
          </div>
          <form action={signOut}>
            <button className="icon-button" aria-label={t("Sign out")}>
              <LogOut size={17} />
            </button>
          </form>
        </div>
      </div>
    </>
  );

  return (
    <>
      <a className="workspace-skip" href="#main-content">
        {t("Skip to main content")}
      </a>
      <div className="mobile-top">
        <Link href={base} className="wordmark" prefetch={false}>
          barbershop<span>os</span>
        </Link>
        <button
          ref={trigger}
          type="button"
          className="icon-button"
          aria-haspopup="dialog"
          aria-controls="workspace-menu"
          aria-label={t("Open menu")}
          aria-expanded={open}
          onClick={() => {
            drawer.current?.showModal();
            setOpen(true);
          }}
        >
          <Menu aria-hidden="true" />
        </button>
      </div>
      <dialog
        id="workspace-menu"
        ref={drawer}
        className="workspace-drawer"
        aria-label={t("Main navigation")}
        onClose={() => {
          setOpen(false);
          if (trigger.current?.offsetWidth)
            trigger.current.focus({ preventScroll: true });
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu();
        }}
      >
        <div className="drawer-panel">
          <div className="drawer-heading">
            <strong>{t("Main navigation")}</strong>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Close menu")}
              onClick={closeMenu}
            >
              <X aria-hidden="true" />
            </button>
          </div>
          {contents}
        </div>
      </dialog>
      <aside className="sidebar">
        <Link className="wordmark" href={base} prefetch={false}>
          barbershop<span>os</span>
          <span className="wordmark-symbol">
            <Scissors size={19} />
          </span>
        </Link>
        {contents}
      </aside>
    </>
  );
}
