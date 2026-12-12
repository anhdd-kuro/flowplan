"use client";
import type { ReactNode } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { StatusBadge, type Tone } from "@/modules/ui/ui/form-primitives";

// The state of a section in one line: badges, a sentence and – for a
// problem – the way to fix it ("SMTP nicht eingerichtet · So richtest du es ein").
export type StatusItem = { tone: Tone; label: string; title?: string };
export function AdminStatus({ items, children, action }: { items: StatusItem[]; children?: ReactNode; action?: ReactNode }) {
  const t = useT();
  return (
    <div className="admin-status" role="status" aria-label={t("Zustand", "State")}>
      <div className="admin-status-badges col-span-full flex flex-wrap items-center gap-fixed-6">
        {items.map((item) => (
          <StatusBadge key={item.label} tone={item.tone} title={item.title}>
            {item.label}
          </StatusBadge>
        ))}
      </div>
      {children && <p>{children}</p>}
      {action && <div className="admin-status-action">{action}</div>}
    </div>
  );
}

// A link to another section (or anchor) of the administration, or outside.
export function FixLink({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/.test(href);
  return (
    <a className="admin-fix-link inline-flex items-center gap-fixed-4 min-h-fixed-32 [font-weight:500]" href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
      {children}
      <ArrowRight size={14} aria-hidden />
    </a>
  );
}
