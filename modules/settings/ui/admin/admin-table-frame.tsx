import type { ReactNode } from "react";

export function AdminTableFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={[
        "overflow-hidden rounded-b-[0.875rem]",
        "[&_.responsive-table_tr:last-child_td]:border-b-0",
        "[&_.responsive-table_:is(th,td):first-child]:pl-5.5 [&_.responsive-table_:is(th,td):last-child]:pr-5.5",
        "admin-table-narrow:[&_.responsive-table]:px-4 admin-table-narrow:[&_.responsive-table]:py-0",
        "admin-table-narrow:[&_.responsive-table_:is(th,td):first-child]:px-0 admin-table-narrow:[&_.responsive-table_:is(th,td):last-child]:px-0",
        className,
      ].filter(Boolean).join(" ")}
    >
      {children}
    </div>
  );
}
