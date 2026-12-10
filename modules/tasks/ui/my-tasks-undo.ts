"use client";
// #1026: ticking a task or record off shows "… erledigt · Rückgängig";
// ⌘Z / Ctrl+Z (not while typing in a field or the editor, not with a
// dialog open) brings back the last one ticked off here – pressed again,
// the one before, up to the last UNDO_KEEP of this visit. A task gets its
// state from before (task.update, a recurring task's next occurrence goes
// again), a record the value of its status or checkbox from before
// (row.update) – the steps of tasks.batch.undo (modules/api/my-tasks-batch.ts),
// which runs them. "Erledigt" of a selection counts as one.
//
// #1029: in the start page's widget the shortcut works while the focus is in
// the widget – or nowhere (the row ticked off has gone) after its own tick-off.
import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "@/modules/ui/ui/ui";
import { dismissToast, showUndo, UNDO_COMBO } from "@/modules/ui/ui/toast";
import { eventMatches, isMacPlatform } from "@/modules/ui/keymap";
import { useT } from "@/modules/i18n/ui/i18n";

// What brings back one tick-off (or one "Erledigt" of a selection): the
// steps of tasks.batch.undo, the keys of its rows.
type TickUndo = { id: number; keys: string[]; steps: unknown[]; toast?: number };
// How many tick-offs ⌘Z / Ctrl+Z can bring back, the latest first.
const UNDO_KEEP = 10;
// Someone is typing: ⌘Z / Ctrl+Z belongs to the field or the editor. A
// box just ticked keeps the focus – that is no typing.
const NOT_TYPED = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);
const typingIn = (el: Element | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    (el instanceof HTMLInputElement ? !NOT_TYPED.has(el.type) : /^(TEXTAREA|SELECT)$/.test(el.tagName)) ||
    !!el.closest("[contenteditable='true']"));
// The widget that ticked off last: ⌘Z with the focus nowhere is its.
let lastTicker: object | null = null;

export function useTickUndo({
  list,
  compact,
  reload,
  onChanged,
  onError,
}: {
  list: RefObject<HTMLElement | null>;
  // The start page's widget (#1029).
  compact: boolean;
  // Both sources again, after a tick-off came back.
  reload: () => Promise<void>;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const t = useT();
  // The tick-offs of this visit that can still be brought back.
  const ticks = useRef<TickUndo[]>([]);
  const tickSerial = useRef(0);
  // This list, for "the widget that ticked off last" (#1029).
  const [ticker] = useState(() => ({}));
  const forget = (key: string) => {
    ticks.current = ticks.current.filter((tick) => !tick.keys.includes(key));
  };
  const undoTick = async (tick: TickUndo) => {
    ticks.current = ticks.current.filter((x) => x.id !== tick.id);
    // Its offer goes too (brought back with the keys, not the button).
    if (tick.toast !== undefined) dismissToast(tick.toast);
    try {
      await api("/api/command", { action: "tasks.batch.undo", undo: tick.steps });
    } catch (e) {
      onError((e as Error).message);
    }
    await reload();
    onChanged();
  };
  const remember = (label: string, keys: string[], steps: unknown[], message?: string) => {
    const tick: TickUndo = { id: ++tickSerial.current, keys, steps };
    ticks.current = [...ticks.current.filter((x) => !keys.some((k) => x.keys.includes(k))), tick].slice(-UNDO_KEEP);
    const name = label.length > 60 ? `${label.slice(0, 59)}…` : label;
    lastTicker = ticker;
    tick.toast = showUndo(message ?? t(`„${name}“ erledigt`, `“${name}” completed`), () => undoTick(tick));
  };
  // ⌘Z / Ctrl+Z: the last tick-off back – unless someone types, a dialog
  // or menu is open, or the toast's own offer takes it (modules/ui/ui/toast.tsx).
  const undoLast = useRef<() => boolean>(() => false);
  undoLast.current = () => {
    const tick = ticks.current[ticks.current.length - 1];
    if (!tick) return false;
    void undoTick(tick);
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || !eventMatches(e, UNDO_COMBO, isMacPlatform())) return;
      const el = e.target instanceof Element ? e.target : null;
      if (typingIn(el) || typingIn(document.activeElement) || el?.closest('[role="dialog"], [role="menu"]')) return;
      // A dialog, or the destination panel of "Aufgabe hinzufügen …" (#1023) open.
      if (document.querySelector('[role="dialog"][aria-modal="true"], .my-tasks-target-panel')) return;
      // The widget (#1029): with the focus in it – or nowhere (the row
      // ticked off has gone) after its own tick-off.
      if (compact) {
        const focus = document.activeElement;
        const nowhere = !focus || focus === document.body;
        if (!(list.current?.contains(focus) || (nowhere && lastTicker === ticker))) return;
      }
      if (undoLast.current()) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [compact, ticker, list]);
  return { remember, forget };
}
