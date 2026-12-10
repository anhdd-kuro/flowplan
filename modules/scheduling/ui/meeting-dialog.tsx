"use client";
// Editing a meeting (#953), one compact column like a calendar's event:
// the title; day, start – end and time zone; the repeat; who is invited
// (members, and addresses by e-mail when the instance sends mail) with
// "Zeit finden" below it – it asks for everyone's busy times (only blocks,
// never what they are) and offers the free ones –; then, folded away under
// "Mehr Optionen", the reminder and the agenda. Planning a new meeting is
// the step dialog of modules/scheduling/ui/meeting-wizard.tsx.
import { useMemo, useState, type ReactNode } from "react";
import { ArrowsClockwise, CalendarBlank, CaretRight, Globe, MagnifyingGlass, UsersThree } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { Modal, api, reportError } from "@/modules/ui/ui/ui";
import { Select } from "@/modules/ui/ui/select";
import { PeoplePicker, type ExternalInvitee } from "@/modules/chat/ui/people-picker";
import { LOCALE_TAG } from "@/modules/i18n/locale-tag";
import type { Recurrence } from "@/modules/shared/recurrence";
import { MEETING_LIMITS, REMIND_CHOICES, clock, durationTo, minutesOf } from "@/modules/scheduling/meeting-wizard";
import { formatWhen, localOf, timeZones, zonedMs, type MeetingDetail } from "./meeting-format";
import { cn } from "@/modules/ui/cn";
import { DATE, FIELD, FIELD_LABEL, FIND, INLINE, LINE, LINE_BODY, LINE_ICON, LINE_ICON_LABELLED, LINE_ICON_PAD, LINE_LABEL, NOTE, NUMBER, REPEAT, SLOT, SLOTS, SPAN, TIMES, ZONE, ZONE_WRAP } from "./plan-classes";

export type MeetingDialogContext = {
  workspaceId: string;
  me: { id: string; name: string };
  members: readonly { id: string; name: string; email?: string | null; guest?: boolean | number }[];
  // Spaces the person may add pages to (the minutes page goes there).
  spaces: readonly { id: string; name: string }[];
  guestLinks: boolean;
  mail: boolean;
  // Calls are on, and calls this person starts can be recorded (a media
  // server): what the wizard's "Extras" says about recording.
  calls?: boolean;
  recording?: boolean;
};
type FreeBusy = { people: { id: string; name: string; shared: boolean; busy: [number, number][] }[]; slots: number[] };
const DAY_MIN = 24 * 60;

// One line of the plan: an icon, a small label (what the fields are for;
// the fields carry their own names) and the fields.
function Line({ icon, label, children, className = "" }: { icon: ReactNode; label?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn(LINE, className)}>
      <span className={cn(LINE_ICON, label ? LINE_ICON_LABELLED : LINE_ICON_PAD)} aria-hidden="true">
        {icon}
      </span>
      <div className={LINE_BODY}>
        {label && (
          <span className={LINE_LABEL} aria-hidden="true">
            {label}
          </span>
        )}
        {children}
      </div>
    </div>
  );
}

export function MeetingDialog({ ctx, meeting, onClose, onSaved }: { ctx: MeetingDialogContext; meeting: MeetingDetail; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useT();
  const tag = LOCALE_TAG;
  const zones = useMemo(timeZones, []);
  const [zone, setZone] = useState(meeting.timeZone);
  const [title, setTitle] = useState(meeting.title);
  const [start, setStart] = useState(meeting.start);
  const [duration, setDuration] = useState(meeting.duration);
  const [agenda, setAgenda] = useState(meeting.agenda);
  const [freq, setFreq] = useState<Recurrence["freq"] | "">(meeting.rule?.freq ?? "");
  const [interval, setInterval] = useState(meeting.rule?.interval ?? 1);
  const [until, setUntil] = useState(meeting.rule?.until ?? "");
  const [count, setCount] = useState<number | "">(meeting.rule?.count ?? "");
  const [members, setMembers] = useState<string[]>(meeting.attendees.filter((a) => a.userId).map((a) => a.userId!));
  const [emails, setEmails] = useState<ExternalInvitee[]>(
    meeting.attendees.filter((a) => a.external && a.email).map((a) => (a.name && a.name !== a.email ? { email: a.email!, name: a.name } : { email: a.email! })),
  );
  const [remind, setRemind] = useState(meeting.remindMin);
  const [more, setMore] = useState(false);
  const [free, setFree] = useState<FreeBusy | null>(null);
  const [busy, setBusy] = useState(false);
  const poll = meeting.status === "poll";
  const people = useMemo(
    () => ctx.members.filter((m) => !m.guest && m.id !== ctx.me.id).map((m) => ({ id: m.id, name: m.name, ...(m.email ? { email: m.email } : {}) })),
    [ctx.members, ctx.me.id],
  );
  const noMail = t(
    "Einladungen per E-Mail an Adressen ohne Konto gehen erst, wenn die Instanz E-Mails verschicken kann (SMTP).",
    "Invitations by e-mail to addresses without an account need the instance to send e-mail (SMTP).",
  );

  // Day, start and end: the end keeps the length when the start moves; an
  // end before the start is on the next day.
  const day = start.slice(0, 10);
  const from = start.slice(11, 16);
  const endMin = (minutesOf(from) + duration) % DAY_MIN;
  const nextDay = minutesOf(from) + duration >= DAY_MIN;

  const rule = (): Recurrence | null =>
    freq ? { freq, interval: Math.max(1, Math.min(99, interval || 1)), ...(until ? { until } : {}), ...(count && !until ? { count: Number(count) } : {}) } : null;

  async function findTime() {
    try {
      const from = Math.max(Date.now(), zonedMs(`${start.slice(0, 10)}T00:00`, zone));
      const q = new URLSearchParams({
        workspace: ctx.workspaceId,
        users: [ctx.me.id, ...members].join(","),
        from: String(from),
        to: String(from + 14 * 86_400_000),
        duration: String(duration),
        zone,
      });
      setFree(await api<FreeBusy>(`/api/scheduling/freebusy?${q}`));
    } catch (e) {
      reportError(e);
    }
  }
  async function save() {
    setBusy(true);
    try {
      await api("/api/command", {
        action: "scheduling.update",
        meetingId: meeting.id,
        title,
        agenda,
        timeZone: zone,
        duration,
        members,
        emails,
        remindMin: remind,
        ...(poll ? {} : { start, rule: rule() }),
      });
      onSaved(meeting.id);
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  }
  const valid = title.trim() && !!start && duration >= 5;

  return (
    <Modal
      open
      onClose={onClose}
      title={t("Meeting bearbeiten", "Edit meeting")}
      sheet
      className="meeting-dialog at-sheet:h-[min(100dvh,calc(100dvh-var(--safe-top)-0.5rem))] at-sheet:max-h-none"
    >
      <form
        className="flex flex-col gap-4 [--meeting-pad:var(--modal-pad,1.4375rem)] at-sheet:min-h-[calc(100%-4rem)] at-sheet:[--meeting-pad:1.25rem] at-sheet:[&>:not(:first-child)_:is(input,select,textarea)]:text-[1rem]"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void save();
        }}
      >
        <input
          className="input w-full text-[1.125rem] font-semibold"
          value={title}
          maxLength={MEETING_LIMITS.title}
          required
          autoFocus
          aria-label={t("Titel", "Title")}
          placeholder={t("Titel hinzufügen", "Add a title")}
          onChange={(e) => setTitle(e.target.value)}
        />

        {!poll && (
          <Line icon={<CalendarBlank size={18} />} label={t("Wann", "When")}>
            <div className={TIMES}>
              <input
                className={DATE}
                type="date"
                value={day}
                required
                aria-label={t("Datum", "Date")}
                onChange={(e) => e.target.value && setStart(`${e.target.value}T${from}`)}
              />
              <span className={SPAN}>
                <input
                  className={DATE}
                  type="time"
                  value={from}
                  required
                  aria-label={t("Beginn", "Start")}
                  onChange={(e) => e.target.value && setStart(`${day}T${e.target.value}`)}
                />
                <span className="text-secondary-text" aria-hidden="true">
                  –
                </span>
                <input
                  className={DATE}
                  type="time"
                  value={clock(endMin)}
                  required
                  aria-label={t("Ende", "End")}
                  onChange={(e) => e.target.value && setDuration(durationTo(start, e.target.value))}
                />
                {nextDay && <span className={NOTE}>{t("(+1 Tag)", "(+1 day)")}</span>}
              </span>
              <span className={ZONE_WRAP}>
                <Globe size={16} className="text-secondary-text" aria-hidden="true" />
                <Select className={ZONE} value={zone} aria-label={t("Zeitzone", "Time zone")} onChange={(e) => setZone(e.target.value)}>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </Select>
              </span>
            </div>
          </Line>
        )}

        {!poll && (
          <Line icon={<ArrowsClockwise size={18} />} label={t("Wiederholen", "Repeat")}>
            <div className={TIMES}>
              <Select className={REPEAT} value={freq} aria-label={t("Wiederholen", "Repeat")} onChange={(e) => setFreq(e.target.value as Recurrence["freq"] | "")}>
                <option value="">{t("Wiederholt sich nicht", "Does not repeat")}</option>
                <option value="daily">{t("Täglich", "Daily")}</option>
                <option value="weekly">{t("Wöchentlich", "Weekly")}</option>
                <option value="monthly">{t("Monatlich", "Monthly")}</option>
                <option value="yearly">{t("Jährlich", "Yearly")}</option>
              </Select>
              {freq && (
                <>
                  <label className={INLINE}>
                    <span>{t("alle", "every")}</span>
                    <input
                      className={NUMBER}
                      type="number"
                      min={1}
                      max={99}
                      value={interval}
                      aria-label={t("Alle … (Intervall)", "Every … (interval)")}
                      onChange={(e) => setInterval(Number(e.target.value))}
                    />
                  </label>
                  <label className={INLINE}>
                    <span>{t("bis", "until")}</span>
                    <input className={DATE} type="date" value={until} aria-label={t("Bis (Datum)", "Until (date)")} onChange={(e) => setUntil(e.target.value)} />
                  </label>
                  <label className={INLINE}>
                    <span>{t("oder", "or")}</span>
                    <input
                      className={NUMBER}
                      type="number"
                      min={2}
                      max={1000}
                      value={count}
                      disabled={!!until}
                      aria-label={t("Oder Anzahl", "Or count")}
                      onChange={(e) => setCount(e.target.value ? Number(e.target.value) : "")}
                    />
                    <span>{t("mal", "times")}</span>
                  </label>
                </>
              )}
            </div>
          </Line>
        )}

        <Line icon={<UsersThree size={18} />} label={t("Eingeladen", "Invited")}>
          <PeoplePicker
            people={people}
            chosen={members}
            onChange={setMembers}
            max={MEETING_LIMITS.members}
            label={t("Eingeladen", "Invited")}
            hideLabel
            listOnFocus
            hint={ctx.mail ? t("Mitglieder auswählen oder eine E-Mail-Adresse eingeben und Enter drücken.", "Choose members, or type an e-mail address and press Enter.") : noMail}
            full={t(`Höchstens ${MEETING_LIMITS.members} Mitglieder.`, `At most ${MEETING_LIMITS.members} members.`)}
            workspaceId={ctx.workspaceId}
            externals={{ list: emails, onChange: setEmails, allowed: ctx.mail, reason: noMail, max: MEETING_LIMITS.emails }}
          />
          {!poll && (
            <div className={FIND}>
              <button type="button" className="button compact" onClick={() => void findTime()}>
                <MagnifyingGlass size={14} aria-hidden="true" /> {t("Zeit finden", "Find a time")}
              </button>
              {free && free.people.some((p) => !p.shared) && (
                <p className={NOTE}>
                  {t("Ohne freigegebene Zeiten:", "Without shared times:")} {free.people.filter((p) => !p.shared).map((p) => p.name).join(", ")}
                </p>
              )}
              {free &&
                (free.slots.length ? (
                  <div className={SLOTS} role="group" aria-label={t("Freie Zeiten", "Free times")}>
                    {free.slots.map((s) => {
                      const value = localOf(s, zone);
                      return (
                        <button type="button" key={s} className={SLOT} aria-pressed={value === start} onClick={() => setStart(value)}>
                          {formatWhen(s, duration, zone, tag)}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className={NOTE}>{t("In den nächsten zwei Wochen gibt es keine gemeinsame freie Zeit.", "There is no common free time in the next two weeks.")}</p>
                ))}
            </div>
          )}
        </Line>

        <details className="border-t border-t-border pt-3" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
          <summary className="-ms-1 inline-flex min-h-8 cursor-pointer list-outside list-none items-center gap-2 rounded-[0.375rem] py-0 pr-2 pl-1 font-semibold text-secondary-text hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <CaretRight
              size={14}
              weight="bold"
              className="[transition:transform_0.15s_var(--ease-out)] motion-reduce:[transition:none] [details[open]>summary>&]:[transform:rotate(90deg)]"
              aria-hidden="true"
            />
            {t("Mehr Optionen", "More options")}
          </summary>
          <div className="flex flex-col gap-4 pt-3 pr-0 pb-0 pl-8 at-sheet:ps-0">
            <label className={FIELD}>
              <span className={FIELD_LABEL}>{t("Erinnerung", "Reminder")}</span>
              <Select value={remind} onChange={(e) => setRemind(Number(e.target.value))}>
                {[...new Set([...REMIND_CHOICES, remind])].map((n) => (
                  <option key={n} value={n}>
                    {n ? t(`${n} Minuten vorher`, `${n} minutes before`) : t("Keine", "None")}
                  </option>
                ))}
              </Select>
            </label>
            <label className={FIELD}>
              <span className={FIELD_LABEL}>{t("Agenda (ein Punkt pro Zeile)", "Agenda (one item per line)")}</span>
              <textarea className="input" rows={4} maxLength={MEETING_LIMITS.agenda} value={agenda} onChange={(e) => setAgenda(e.target.value)} />
            </label>
          </div>
        </details>

        <div className="modal-actions position-sticky bottom-[calc(var(--modal-edge,0rem)-var(--meeting-pad))] z-2 mx-[calc(-1*var(--meeting-pad))] mt-2 mb-[calc(var(--modal-edge,0rem)-var(--meeting-pad))] border-t border-t-border [background:var(--modal-bg,var(--bg))] px-(--meeting-pad) pt-3 pb-[calc(var(--meeting-pad)-var(--modal-edge,0rem))] at-sheet:bottom-[calc(-1.25rem-var(--safe-bottom,0rem))] at-sheet:ms-[calc(-1.25rem-var(--safe-left,0rem))] at-sheet:me-[calc(-1.25rem-var(--safe-right,0rem))] at-sheet:mt-auto at-sheet:mb-[calc(-1.25rem-var(--safe-bottom,0rem))] at-sheet:ps-[calc(1.25rem+var(--safe-left,0rem))] at-sheet:pe-[calc(1.25rem+var(--safe-right,0rem))] at-sheet:pt-3 at-sheet:pb-[calc(0.875rem+var(--safe-bottom,0rem))]">
          <button type="button" className="button" onClick={onClose}>
            {t("Abbrechen", "Cancel")}
          </button>
          {/* Waiting for input: a quiet button, not a pale, see-through primary (like the chat's dialogs). */}
          <button type="submit" className="button primary disabled:border-border disabled:[background:var(--hover)] disabled:text-muted-foreground disabled:opacity-100" disabled={busy || !valid}>
            {t("Speichern", "Save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
