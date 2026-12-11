// The Litestream browser test locates the live toolbar by its class.
export const monitoringToolbar = "mon-toolbar mb-3.5 flex flex-wrap items-center gap-x-3.5 gap-y-2";

// Keep the physical left margin in RTL. Only native selects grow in narrow containers.
const rangeLabel = "m-0 inline-flex flex-row items-center gap-2 text-[0.8125rem] font-normal text-secondary-text admin-table-narrow:w-full [&_select]:w-auto admin-table-narrow:[&_select]:flex-1";
export const monitoringRange = `${rangeLabel} ml-auto admin-table-narrow:ml-0`;
export const quotaSortRange = `${rangeLabel} whitespace-nowrap`;
