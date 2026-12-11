import { Megaphone, PaperPlaneTilt } from "@phosphor-icons/react";
import type { MonitoringEvent } from "@/modules/admin-console/admin-monitoring";
import { useT } from "@/modules/i18n/ui/i18n";
import { cn } from "@/modules/ui/cn";
import { ago, dateTime } from "./monitoring-format";
import { iconColors } from "./monitoring-icon-colors";
import { eventText, eventTone, TONE_ICON, TONE_WORD } from "./monitoring-parts";

export function EventList({ events }: { events: MonitoringEvent[] }) {
  const t = useT();
  return (
    <ul className="mon-events display-grid max-h-130 m-0 p-0 overflow-y-auto list-none">
      {events.map((e, i) => {
        const text = eventText(e, t);
        const tone = eventTone(e);
        const ToneIcon = e.kind === "maintenance" ? Megaphone : e.kind === "alert_sent" ? PaperPlaneTilt : TONE_ICON[tone];
        return (
          <li
            key={`${e.kind}-${e.at}-${i}`}
            className="display-grid grid-cols-[auto_minmax(0,1fr)_auto] health-compact:grid-cols-[auto_minmax(0,1fr)] [align-items:start] gap-2.5 py-2.5 px-0 border-t border-t-border text-md"
          >
            <span className={cn("display-grid place-items-center flex-none size-6.5 rounded-[0.5rem] bg-position-[initial]", tone, iconColors[tone])} aria-hidden>
              <ToneIcon size={15} weight="bold" />
            </span>
            <div>
              <strong className="font-[550]">
                <span className="sr-only">{TONE_WORD(tone, t)}: </span>
                {text.title}
              </strong>
              {text.detail && <small className="block text-muted-foreground text-sm wrap-anywhere">{text.detail}</small>}
            </div>
            <time className="text-muted-foreground text-sm whitespace-nowrap health-compact:col-start-2" dateTime={new Date(e.at).toISOString()} title={dateTime(e.at)}>
              {ago(e.at, t)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}
