"use client";
// Administration → Überwachung → Fehler & Sicherheit
// (#settings/instance/monitoring/security; /api/admin/monitoring?view=security):
// the errors in detail and those of external services over the range
// picked at the top (they load their own data), refused requests, the
// restarts and every event of 14 days with its filter.
import { useState } from "react";
import { CheckCircle } from "@phosphor-icons/react";
import type { MonitoringEvent, MonitoringSecurityTab } from "@/modules/admin-console/admin-monitoring";
import { useT } from "@/modules/i18n/ui/i18n";
import { BarChart, ChartTable, Legend } from "@/modules/ui/ui/charts";
import { EmptyState } from "@/modules/ui/ui/form-primitives";
import { useLive } from "./use-live";
import { bytes, longDay, num, shortDay } from "./monitoring-format";
import { ErrorDetailsCard, UpstreamFailuresCard, type ErrorSlot } from "./monitoring-errors";
import { RestartsCard } from "./monitoring-restarts";
import { EventList } from "./monitoring-event-list";
import { Card, Grid, TabFrame, type Range } from "./monitoring-parts";

const EVENT_FILTERS = ["all", "error", "warn", "info"] as const;

export default function SecurityTab({ range, onRange, slot, onSlot }: { range: Range; onRange: (range: Range) => void; slot: ErrorSlot | null; onSlot: (slot: ErrorSlot | null) => void }) {
  const live = useLive<MonitoringSecurityTab>("/api/admin/monitoring?view=security");
  return (
    <TabFrame live={live} range={range} onRange={onRange}>
      {(d) => (
        <Grid>
          <ErrorDetailsCard range={range} refreshKey={d.errorsDay.errors} slot={slot} onSlot={onSlot} />
          <UpstreamFailuresCard range={range} refreshKey={d.errorsDay.errors} />
          <Refused d={d} />
          <Events events={d.events} />
          <RestartsCard />
        </Grid>
      )}
    </TabFrame>
  );
}

const totalItem = "display-grid min-w-0 gap-px px-2.5 py-2 rounded-md bg-surface";

function Refused({ d }: { d: MonitoringSecurityTab }) {
  const t = useT();
  const kinds = [
    ["login_failure", t("Anmeldungen", "Sign-ins"), t("Fehlgeschlagene Anmeldungen", "Failed sign-ins")],
    ["rate_limited", t("Limit (429)", "Limit (429)"), t("Abgewiesen wegen Limit (429)", "Refused by a limit (429)")],
    ["anonymous_refused", t("Anonyme Uploads", "Anonymous uploads"), t("Anonyme Uploads über Tagesbudget", "Anonymous uploads over the daily budget")],
  ] as const;
  const series = kinds.map(([key, label], i) => ({ key, label, values: d.refused.days.map((day) => day[key]), color: i }));
  return (
    <Card
      id="refused"
      title={t("Abgewiesene Anfragen", "Refused requests")}
      description={t("Pro Tag, 14 Tage – ein Anstieg deutet auf Angriffe oder zu knappe Grenzen.", "Per day, 14 days – a rise points to attacks or limits that are too tight.")}
    >
      <ul className="display-grid grid-cols-2 health-compact:grid-cols-1 gap-2 m-0 mb-3 p-0 list-none">
        {kinds.map(([key, , long]) => (
          <li key={key} className={totalItem}>
            <span className="text-secondary-text text-[0.75rem]">{long}</span>
            <strong className="text-[0.875rem] tabular-nums">{t(`${num(d.refused.totals[key].day)} in 24 Std.`, `${num(d.refused.totals[key].day)} in 24 h`)}</strong>
            <small className="text-muted-foreground text-[0.71875rem]">{t(`${num(d.refused.totals[key].hour)} in der letzten Stunde · ${num(d.refused.totals[key].week)} in 7 Tagen`, `${num(d.refused.totals[key].hour)} in the last hour · ${num(d.refused.totals[key].week)} in 7 days`)}</small>
          </li>
        ))}
        <li className={totalItem}>
          <span className="text-secondary-text text-[0.75rem]">{t("Anonyme Uploads heute", "Anonymous uploads today")}</span>
          <strong className="text-[0.875rem] tabular-nums">{bytes(d.refused.anonymousBytesToday)}</strong>
        </li>
      </ul>
      <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />
      <BarChart title={t("Abgewiesene Anfragen je Tag", "Refused requests per day")} description={t("Fehlgeschlagene Anmeldungen, Limits und anonyme Uploads je Tag.", "Failed sign-ins, limits and anonymous uploads per day.")} labels={d.refused.days.map((x) => shortDay(x.day))} tips={d.refused.days.map((x) => longDay(x.day))} series={series} formatY={(n) => num(n)} />
      <ChartTable caption={t("Abgewiesene Anfragen je Tag", "Refused requests per day")} head={[t("Tag", "Day"), ...series.map((s) => s.label)]} rows={[...d.refused.days].reverse().map((x) => [longDay(x.day), num(x.login_failure), num(x.rate_limited), num(x.anonymous_refused)])} />
    </Card>
  );
}

function Events({ events }: { events: MonitoringEvent[] }) {
  const t = useT();
  const [filter, setFilter] = useState<(typeof EVENT_FILTERS)[number]>("all");
  const shown = events.filter((e) => filter === "all" || e.level === filter || (filter === "info" && e.level === "ok"));
  const label = { all: t("Alle", "All"), error: t("Fehler", "Errors"), warn: t("Warnungen", "Warnings"), info: t("Hinweise", "Notes||level") };
  const counts = { all: events.length, error: events.filter((e) => e.level === "error").length, warn: events.filter((e) => e.level === "warn").length, info: events.filter((e) => e.level === "info" || e.level === "ok").length };
  return (
    <Card id="events" title={t("Ereignisse", "Events")} description={t("Fehler, Warnungen und Wartung der letzten 14 Tage.", "Errors, warnings and maintenance of the last 14 days.")}>
      <div className="mon-filters mb-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t("Ereignisse filtern", "Filter events")}>
        {EVENT_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-[62.4375rem] border border-solid border-border bg-background px-3 py-0 text-[0.78125rem] text-secondary-text aria-[pressed=false]:hover:bg-hover aria-pressed:border-primary aria-pressed:bg-blue-light aria-pressed:text-foreground admin-main-narrow:min-h-11"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {label[f]} <span className="text-muted-foreground">{counts[f]}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <EventList events={shown} />
      ) : (
        <EmptyState icon={<CheckCircle size={20} />} title={t("Nichts in diesem Filter.", "Nothing in this filter.")} />
      )}
    </Card>
  );
}
