import { Check, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function Notice({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? Check : TriangleAlert;
  return (
    <p
      role={ok ? "status" : "alert"}
      className={`notice ${ok ? "success" : "failure"}`}
    >
      <Icon size={16} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function EmptyState({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div className="panel empty-state">
      <Icon size={32} aria-hidden="true" />
      {children}
    </div>
  );
}
