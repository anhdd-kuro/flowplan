"use client";
// The waiting room for moderators: a coloured banner at the top of the
// meeting (modules/scheduling/ui/meeting-view.tsx) and of the call (the
// call screen) – "2 warten im Warteraum" with "Hereinlassen" per person and
// "Alle hereinlassen" – and a short notice with a soft sound when someone
// starts waiting, also while the call is the small bar. The sound follows
// the person's notification sound (none when it is off) and stays silent
// while they do not want to be disturbed (their status, modules/chat/chat-presence.ts).
//
// A meeting's waiting room is asked for through GET /api/scheduling/waiting
// – again when the live signal says the meeting changed (a guest knocked)
// and every so often; a call's own guest link has its store in
// ./call-guests.tsx.
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { UserCirclePlus } from "@phosphor-icons/react";
import { chimeAllowed, newlyWaiting, type WaitingGuest } from "@/modules/calls/prejoin";
import { notificationSound, playNotificationSound } from "@/modules/notifications/notification-sound-client";
import { useT } from "@/modules/i18n/ui/i18n";
import { api } from "@/modules/ui/ui/ui";
import { showToast } from "@/modules/ui/ui/toast";
import { cn } from "@/modules/ui/cn";
import "@/modules/calls/ui/waiting-room.css";

export type { WaitingGuest };

// "2 warten im Warteraum" with the people below; nothing when nobody waits.
// `onDecide(id, allow)`: let in or refuse one; `onAll`: let everyone in.
export function WaitingBanner({ guests, onDecide, onAll, className = "" }: { guests: readonly WaitingGuest[]; onDecide: (id: string, allow: boolean) => unknown; onAll: () => unknown; className?: string }) {
  const t = useT();
  const waiting = guests.filter((g) => g.state === "waiting");
  if (!waiting.length) return null;
  const n = waiting.length;
  return (
    <section className={cn("waiting-banner display-grid min-w-0 animate-waiting-banner-in gap-2 rounded-[0.75rem] border border-waiting-edge bg-waiting px-3.5 py-3 text-foreground", className)} role="region" aria-label={t("Warteraum", "Waiting room")}>
      <div className="flex flex-wrap items-center gap-2 [&>svg]:flex-none [&>svg]:text-warn">
        <UserCirclePlus size={18} weight="fill" aria-hidden />
        <strong className="min-w-0 flex-auto text-md-plus font-semibold">{n === 1 ? t("1 wartet im Warteraum", "1 waiting in the waiting room") : t(`${n} warten im Warteraum`, `${n} waiting in the waiting room`)}</strong>
        {n > 1 && (
          <button type="button" className="button compact primary" onClick={() => void onAll()}>
            {t("Alle hereinlassen", "Admit everyone")}
          </button>
        )}
      </div>
      <ul className="m-0 display-grid list-none gap-1.5 p-0">
        {waiting.map((g) => (
          <li key={g.id} className="flex min-w-0 items-center gap-2 [&_.button]:flex-none">
            <span className="min-w-0 flex-auto overflow-hidden text-md text-ellipsis whitespace-nowrap">{g.name}</span>
            <button type="button" className="button compact" onClick={() => void onDecide(g.id, false)}>
              {t("Ablehnen", "Refuse")}
            </button>
            <button type="button" className="button compact primary" onClick={() => void onDecide(g.id, true)}>
              {t("Hereinlassen", "Admit")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Do not disturb right now (asked at most once a minute; unknown: not).
let silenced: { at: number; value: boolean } | null = null;
async function silencedNow() {
  if (silenced && Date.now() - silenced.at < 60_000) return silenced.value;
  try {
    const s = await api<{ silenced?: boolean }>("/api/chat/status");
    silenced = { at: Date.now(), value: !!s.silenced };
  } catch {
    silenced = { at: Date.now(), value: false };
  }
  return silenced.value;
}

// The notice when someone starts waiting: a toast ("Gina wartet im
// Warteraum" with "Hereinlassen") and a soft sound. `on`: this tab
// moderates (else nothing).
export function useWaitingNotice(guests: readonly WaitingGuest[], on: boolean, admit: (id: string) => unknown, admitAll: () => unknown) {
  const t = useT();
  const known = useRef<Set<string>>(new Set());
  const actions = useRef({ admit, admitAll });
  actions.current = { admit, admitAll };
  useEffect(() => {
    if (!on) return;
    const fresh = newlyWaiting(known.current, guests);
    known.current = new Set(guests.filter((g) => g.state === "waiting").map((g) => g.id));
    if (!fresh.length) return;
    const waiting = known.current.size;
    const one = fresh.length === 1 && waiting === 1 ? fresh[0] : null;
    showToast({
      text: one ? t(`${one.name} wartet im Warteraum.`, `${one.name} is waiting in the waiting room.`) : t(`${waiting} warten im Warteraum.`, `${waiting} are waiting in the waiting room.`),
      action: one ? { label: t("Hereinlassen", "Admit"), run: () => void actions.current.admit(one.id) } : { label: t("Alle hereinlassen", "Admit everyone"), run: () => void actions.current.admitAll() },
      duration: 10_000,
    });
    const sound = notificationSound();
    void silencedNow().then((quiet) => {
      if (chimeAllowed(sound, quiet)) playNotificationSound("soft");
    });
  }, [guests, on, t]);
}

// ---- A meeting's waiting room (shared by everything that shows it) ----

const POLL_MS = 15_000;
type Entry = { guests: WaitingGuest[]; users: number; timer: number | null; listeners: Set<() => void> };
const entries = new Map<string, Entry>();
const entryOf = (meetingId: string) => {
  let e = entries.get(meetingId);
  if (!e) entries.set(meetingId, (e = { guests: [], users: 0, timer: null, listeners: new Set() }));
  return e;
};
const EMPTY: WaitingGuest[] = [];
function publish(meetingId: string, guests: WaitingGuest[]) {
  const e = entryOf(meetingId);
  e.guests = guests;
  for (const listener of [...e.listeners]) listener();
}
async function loadMeeting(meetingId: string) {
  try {
    publish(meetingId, (await api<{ guests: WaitingGuest[] }>(`/api/scheduling/waiting?id=${encodeURIComponent(meetingId)}`)).guests);
  } catch {
    publish(meetingId, []);
  }
}
// A moderator lets a meeting's guest in (or not); everyone waiting at once.
export async function decideMeetingGuest(meetingId: string, guestId: string, allow: boolean) {
  try {
    const answer = await api<{ guests: WaitingGuest[] }>("/api/command", { action: "scheduling.guest", meetingId, guestId, allow });
    publish(meetingId, answer.guests);
    return true;
  } catch (e) {
    showToast({ text: (e as Error).message, tone: "error" });
    return false;
  }
}

export function useMeetingWaiting(meetingId: string | null) {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!meetingId) return () => {};
      const e = entryOf(meetingId);
      e.listeners.add(listener);
      return () => void e.listeners.delete(listener);
    },
    [meetingId],
  );
  const guests = useSyncExternalStore(subscribe, () => (meetingId ? entryOf(meetingId).guests : EMPTY), () => EMPTY);
  useEffect(() => {
    if (!meetingId) return;
    const e = entryOf(meetingId);
    e.users++;
    if (e.users === 1) {
      void loadMeeting(meetingId);
      e.timer = window.setInterval(() => void loadMeeting(meetingId), POLL_MS);
    }
    const changed = (event: Event) => {
      const keys = (event as CustomEvent<string[] | null>).detail;
      if (!keys || keys.includes(`meeting:${meetingId}`)) void loadMeeting(meetingId);
    };
    window.addEventListener("flowplan:calls-changed", changed);
    return () => {
      window.removeEventListener("flowplan:calls-changed", changed);
      e.users--;
      if (!e.users) {
        if (e.timer !== null) window.clearInterval(e.timer);
        entries.delete(meetingId);
      }
    };
  }, [meetingId]);
  const decide = useCallback((guestId: string, allow: boolean) => (meetingId ? decideMeetingGuest(meetingId, guestId, allow) : false), [meetingId]);
  const all = useCallback(async () => {
    if (!meetingId) return;
    for (const g of entryOf(meetingId).guests.filter((x) => x.state === "waiting")) await decideMeetingGuest(meetingId, g.id, true);
  }, [meetingId]);
  return { guests, decide, all };
}

// Whether a list of guests has someone waiting (for the small bar).
export const waitingCount = (guests: readonly WaitingGuest[]) => guests.filter((g) => g.state === "waiting").length;
