"use client";
// "Eingang sortieren" / "Sort the inbox" (#940): the items of the person's
// capture inbox one at a time – title, text (a voice note's transcript)
// and attachments – with a suggested destination and where it came from
// ("Regel", "Wie zuletzt", "KI", "Zuletzt benutzt"). ✓ moves the item there
// (POST /api/command inbox.apply: rows.transfer or record.toPage on the
// server, checked there), "Ziel ändern" opens the move picker (#929),
// "Überspringen" goes on, "Löschen" puts the record in the trash. With AI a
// better title and a cleaned-up text are offered, old and new side by side;
// only ticked and with ✓ are they applied (the old text stays a version).
// Keys: Enter ✓, → skip, Del delete, E change destination, Esc close.
// Rules ("Wenn Titel enthält … → Ziel") are edited under "Regeln".
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CalendarCheck,
  Check,
  FileText,
  FolderSimple,
  Image as ImageIcon,
  Microphone,
  Paperclip,
  PencilSimple,
  Plus,
  Rows,
  SlidersHorizontal,
  Sparkle,
  Table,
  Trash,
  X,
} from "@phosphor-icons/react";
import { cn } from "@/modules/ui/cn";
import { useT } from "@/modules/i18n/ui/i18n";
import { Modal, api, reportError } from "@/modules/ui/ui/ui";
import { Select } from "@/modules/ui/ui/select";
import { MoveTargetPicker, searchHoldsEscape, touchInput } from "@/modules/documents/ui/move-target-picker";
import { rememberMoveTarget, type MoveTarget } from "@/modules/database-model/move-targets";
import { RULES_MAX, RULE_TEXT_MAX, type RuleField, type SortRule, type SortTier } from "@/modules/capture/inbox-sort-match";
import type { SortFile, SortItem, sortQueue } from "../inbox-sort";
import { slot, type Slots } from "@/modules/ui/host-slots";

type Queue = Awaited<ReturnType<typeof sortQueue>>;
type AiProposal = { state: "loading" } | { state: "failed" } | { state: "done"; target: string | null; title: string; content: string };
// The shell's undo (the slot "undoFor", modules/app-shell/ui/host-registration.ts) and its types.
type UndoFor = Slots["undoFor"];
type UndoState = Parameters<UndoFor>[1];
type Command = ReturnType<NonNullable<ReturnType<UndoFor>>["commands"]>[number];
type Undo = { label: string; commands: Command[] };

const ICONS = { space: FolderSimple, page: FileText, database: Table, record: Rows, journal: CalendarCheck } as const;
const newRuleId = () => Math.random().toString(36).slice(2, 10);
// Typing in a field is never a shortcut.
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || !!target.closest(".select"));

export default function InboxSort({ pageId, onClose, onChanged }: { pageId: string; onClose: () => void; onChanged: () => unknown }) {
  const t = useT();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [failed, setFailed] = useState(false);
  // The items left in this round, and where the person is among them.
  const [items, setItems] = useState<SortItem[]>([]);
  const [index, setIndex] = useState(0);
  const [skipped, setSkipped] = useState(0);
  // Destinations the person picked themselves, per record.
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<Record<string, AiProposal>>({});
  // Which AI proposals are ticked to be applied with ✓.
  const [takeTitle, setTakeTitle] = useState(false);
  const [takeContent, setTakeContent] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [lastTarget, setLastTarget] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const pickerInput = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (keep?: string) => {
      try {
        const next = await api<Queue>(`/api/capture/sort?page=${pageId}`);
        setQueue(next);
        setItems(next.items);
        // Stays on the same item when it is still there (after saving rules).
        setIndex(Math.max(0, keep ? next.items.findIndex((i) => i.rowId === keep) : 0));
        setFailed(false);
      } catch (error) {
        setFailed(true);
        reportError(error);
      }
    },
    [pageId],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const item = items[index] as SortItem | undefined;
  const destinations = useMemo(() => queue?.destinations || [], [queue]);
  const byValue = useMemo(() => new Map(destinations.map((d) => [d.value, d])), [destinations]);
  const usable = (value: string | null | undefined) => !!value && !!byValue.get(value) && !byValue.get(value)!.disabled;
  const proposal = item ? ai[item.rowId] : undefined;
  const done = proposal?.state === "done" ? proposal : null;

  // The AI's suggestion for the item shown (once per item; with AI only).
  useEffect(() => {
    if (!queue?.ai || !item || ai[item.rowId]) return;
    const rowId = item.rowId;
    setAi((all) => ({ ...all, [rowId]: { state: "loading" } }));
    api<{ suggestion: { target: string | null; title: string; content: string } }>("/api/ai/inbox/suggest", { pageId, rowId })
      .then(({ suggestion }) => setAi((all) => ({ ...all, [rowId]: { state: "done", ...suggestion } })))
      .catch(() => setAi((all) => ({ ...all, [rowId]: { state: "failed" } })));
  }, [queue?.ai, item, ai, pageId]);
  // A new item: nothing of the AI's proposal ticked, the picker closed.
  useEffect(() => {
    setTakeTitle(false);
    setTakeContent(false);
    setPicking(false);
  }, [item?.rowId]);

  // The tiers (modules/capture/inbox-sort-match.ts): rule > learned > AI > used last;
  // a destination chosen by hand beats them all.
  const local = item?.suggestion && usable(item.suggestion.target) ? item.suggestion : null;
  const fromAi = done && usable(done.target) ? done.target : null;
  // "Zuletzt benutzt": a move made in this round counts at once.
  const recent = usable(lastTarget) ? { target: lastTarget!, tier: "recent" as const } : local?.tier === "recent" ? local : null;
  const suggestion: { target: string; tier: SortTier | "manual" } | null = !item
    ? null
    : chosen[item.rowId]
      ? { target: chosen[item.rowId], tier: "manual" }
      : local && (local.tier === "rule" || local.tier === "learned")
        ? local
        : fromAi
          ? { target: fromAi, tier: "ai" }
          : recent;
  const target = suggestion ? byValue.get(suggestion.target) : undefined;
  const tierLabel: Record<SortTier | "manual", string> = {
    rule: t("Regel", "Rule"),
    learned: t("Wie zuletzt", "Like last time"),
    ai: t("KI", "AI"),
    recent: t("Zuletzt benutzt", "Recently used"),
    manual: t("Von dir gewählt", "Your choice"),
  };

  // Leaves the item: the next one (or the end of the round).
  const advance = (removed: boolean) => {
    if (!item) return;
    // The next item slides into the place of a removed one.
    if (removed) setItems((list) => list.filter((i) => i.rowId !== item.rowId));
    else setIndex((i) => i + 1);
    requestAnimationFrame(() => body.current?.focus());
  };

  async function run(action: Record<string, unknown>) {
    const result = await api<Record<string, unknown>>("/api/command", action);
    void onChanged();
    return result;
  }
  async function undoPlan(action: Record<string, unknown>, result: unknown, label: string) {
    // modules/app-shell/undo.ts knows how to take inbox.apply and row.delete back; it
    // needs nothing of the workspace for them.
    const undoFor = slot("undoFor");
    const state = { boot: { pages: [], spaces: [] } as unknown as UndoState["boot"], data: null };
    const plan = undoFor(action, state, null, result);
    setUndo(plan ? { label, commands: plan.commands(state) } : null);
  }

  async function accept() {
    if (!item || !suggestion || !target || target.disabled || busy) return;
    setBusy(true);
    const action = {
      action: "inbox.apply",
      pageId,
      rowId: item.rowId,
      version: item.version,
      target: suggestion.target,
      ...(done && takeTitle && done.title ? { title: done.title } : {}),
      ...(done && takeContent && done.content ? { content: done.content } : {}),
    };
    try {
      const result = await run(action);
      rememberMoveTarget(queue!.inbox.workspaceId, suggestion.target);
      setLastTarget(suggestion.target);
      const name = item.title || t("Ohne Titel", "Untitled");
      setStatus(t(`„${name}“ nach „${target.label}“ verschoben`, `“${name}” moved to “${target.label}”`));
      await undoPlan(action, result, t(`„${name}“ zurück in den Eingang`, `“${name}” back to the inbox`));
      advance(true);
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!item || busy) return;
    setBusy(true);
    const action = { action: "row.delete", pageId, rowId: item.rowId };
    try {
      await run(action);
      const name = item.title || t("Ohne Titel", "Untitled");
      setStatus(t(`„${name}“ in den Papierkorb gelegt`, `“${name}” moved to the trash`));
      await undoPlan(action, null, t(`„${name}“ wiederherstellen`, `Restore “${name}”`));
      advance(true);
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  }
  function skip() {
    if (!item) return;
    setSkipped((n) => n + 1);
    setStatus(t("Übersprungen", "Skipped"));
    advance(false);
  }
  async function runUndo() {
    if (!undo || busy) return;
    setBusy(true);
    try {
      for (const command of undo.commands) await run(command);
      setUndo(null);
      setStatus(t("Rückgängig gemacht", "Undone"));
      await load();
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  }
  function openPicker() {
    if (!item) return;
    setPicking(true);
    if (!touchInput()) requestAnimationFrame(() => pickerInput.current?.focus());
  }
  function choose(value: string) {
    if (!item || !usable(value)) return;
    setChosen((all) => ({ ...all, [item.rowId]: value }));
    setPicking(false);
    requestAnimationFrame(() => body.current?.focus());
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || picking || rulesOpen || typing(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
    // Wherever the focus is in the dialog – also when it fell back to the
    // page because the focused button was disabled or removed (✓ clicked,
    // "Übersprungene ansehen") – but not in another layer on top of it.
    const dialog = body.current?.closest('[role="dialog"]');
    const inside = e.target instanceof Node && !!dialog?.contains(e.target);
    if (!inside && e.target !== document.body && e.target !== document.documentElement) return;
    // Enter on a focused button is that button's click.
    if (e.key === "Enter" && e.target instanceof HTMLElement && e.target.closest("button, a, label")) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void accept();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      skip();
    } else if (e.key === "Delete") {
      e.preventDefault();
      void remove();
    } else if (e.key === "e" || e.key === "E") {
      e.preventDefault();
      openPicker();
    }
  };
  // On the document, not on the dialog's body: a key pressed right after ✓
  // was clicked (the button is disabled while busy, so the browser drops its
  // focus to the page until the next frame) would otherwise be lost.
  const keyHandler = useRef(onKeyDown);
  useEffect(() => {
    keyHandler.current = onKeyDown;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandler.current(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  const left = items.length;
  const atEnd = !!queue && (!item || index >= items.length);
  const subtitle = queue ? (left === 1 ? t("1 ungeordnet", "1 unsorted") : t(`${left} ungeordnet`, `${left} unsorted`)) : undefined;
  const fileIcon = (kind: SortFile["kind"]) => (kind === "audio" ? Microphone : kind === "image" ? ImageIcon : Paperclip);
  const TargetIcon = target ? ICONS[target.kind] : FolderSimple;

  return (
    <Modal
      open
      wide
      sheet
      title={t("Eingang sortieren", "Sort the inbox")}
      subtitle={subtitle}
      onClose={onClose}
      onEscapeKeyDown={(e) => {
        searchHoldsEscape(e);
        if (e.defaultPrevented) return;
        // Escape closes the picker or the rules first, then the dialog.
        if (picking || rulesOpen) {
          e.preventDefault();
          setPicking(false);
          setRulesOpen(false);
          requestAnimationFrame(() => body.current?.focus());
        }
      }}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        body.current?.focus();
      }}
    >
      <div className="inbox-sort display-grid min-w-0 gap-3.5 [outline:none]" ref={body} tabIndex={-1} aria-busy={busy || !queue}>
        <div className="flex items-center justify-between gap-2">
          {queue && item && !atEnd && (
            <span className="muted small">
              {t(`Eintrag ${index + 1} von ${left}`, `Item ${index + 1} of ${left}`)}
            </span>
          )}
          <button type="button" className="button compact ml-auto" aria-expanded={rulesOpen} onClick={() => setRulesOpen((o) => !o)} disabled={!queue}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            {t("Regeln", "Rules")}
          </button>
        </div>
        {undo && (
          <div className="flex items-center justify-between gap-2 rounded-md bg-surface px-2.5 py-1.5 text-md">
            <span>{status}</span>
            <button type="button" className="button compact" title={undo.label} onClick={() => void runUndo()} disabled={busy}>
              <ArrowCounterClockwise size={15} aria-hidden="true" />
              {t("Rückgängig", "Undo")}
            </button>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {status}
        </p>
        {rulesOpen && queue ? (
          <SortRules
            rules={queue.rules}
            destinations={destinations}
            workspaceId={queue.inbox.workspaceId}
            onSaved={() => void load(item?.rowId)}
            onClose={() => {
              setRulesOpen(false);
              requestAnimationFrame(() => body.current?.focus());
            }}
          />
        ) : !queue ? (
          <p className="muted">{failed ? t("Der Eingang konnte nicht geladen werden.", "The inbox could not be loaded.") : t("Wird geladen …", "Loading …")}</p>
        ) : atEnd ? (
          <div className="display-grid justify-items-center gap-2.5 py-6 text-center">
            <Check size={28} aria-hidden="true" />
            <p className="m-0">
              {left === 0
                ? t("Alles einsortiert – der Eingang ist leer.", "All sorted – the inbox is empty.")
                : t(`Durchgesehen. ${left} übersprungen.`, `Done for now. ${left} skipped.`)}
            </p>
            {left > 0 && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  setIndex(0);
                  setSkipped(0);
                }}
              >
                {t("Übersprungene ansehen", "Review skipped")}
              </button>
            )}
            {queue.total > queue.items.length && left === 0 && (
              <button type="button" className="button" onClick={() => void load()}>
                {t("Weitere laden", "Load more")}
              </button>
            )}
          </div>
        ) : picking && item ? (
          <div className="display-grid min-w-0 gap-2">
            <MoveTargetPicker
              options={destinations}
              value={suggestion?.target || ""}
              onChange={choose}
              onConfirm={choose}
              workspaceId={queue.inbox.workspaceId}
              label={t("Ziel suchen", "Search destination")}
              inputRef={pickerInput}
            />
            <div className="no-select flex flex-wrap justify-end gap-2">
              <button type="button" className="button capture-narrow:min-h-11 capture-narrow:flex-[1_1_calc(50%-0.5rem)] capture-narrow:justify-center" onClick={() => setPicking(false)}>
                {t("Zurück", "Back")}
              </button>
            </div>
          </div>
        ) : item ? (
          <>
            <article className="display-grid min-w-0 gap-2 rounded-md border border-border bg-surface px-4 py-3.5" aria-label={t("Eintrag", "Item")}>
              <h3 className="m-0 text-[1.0625rem] leading-[1.35] wrap-anywhere">{item.title || t("Ohne Titel", "Untitled")}</h3>
              {item.preview ? <p className="m-0 max-h-[12em] overflow-auto leading-[1.5] whitespace-pre-wrap wrap-anywhere">{item.preview}</p> : <p className="muted small">{t("Kein Inhalt", "No content")}</p>}
              {item.files.length > 0 && (
                <ul className="m-0 flex flex-wrap gap-1.5 p-0 list-none" aria-label={t("Anhänge", "Attachments")}>
                  {item.files.map((f) => {
                    const Icon = fileIcon(f.kind);
                    return (
                      <li key={f.id} className="inline-flex max-w-full items-center gap-1.25 rounded-control border border-border px-2 py-0.5 text-sm-plus text-muted-foreground">
                        <Icon size={15} aria-hidden="true" />
                        <span className="overflow-hidden text-ellipsis whitespace-nowrap">{f.kind === "audio" ? t(`Sprachnotiz: ${f.name}`, `Voice note: ${f.name}`) : f.name}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>
            <section className="display-grid min-w-0 gap-2" aria-label={t("Ziel", "Destination")}>
              <span className="inline-flex items-center gap-1 text-sm-plus font-semibold text-muted-foreground">{t("Ziel", "Destination")}</span>
              {target ? (
                <div className="inbox-sort-destination flex min-w-0 items-center gap-2.5 rounded-md border border-border px-3 py-2.5">
                  <TargetIcon size={18} aria-hidden="true" />
                  <span className="display-grid min-w-0 flex-1">
                    <span className="overflow-hidden text-ellipsis whitespace-nowrap font-semibold">{target.label}</span>
                    {target.path.length > 0 && <span className="muted small overflow-hidden text-ellipsis whitespace-nowrap">{target.path.join(" / ")}</span>}
                  </span>
                  {suggestion && (
                    <span className={cn("inbox-sort-tier inline-flex flex-none items-center gap-0.75 rounded-control px-2 py-0 text-xs-plus font-semibold leading-5", suggestion.tier === "recent" || suggestion.tier === "manual" ? "bg-hover text-foreground" : "bg-blue-light text-accent-strong")} data-tier={suggestion.tier}>
                      {suggestion.tier === "ai" && <Sparkle size={12} aria-hidden="true" />}
                      {tierLabel[suggestion.tier]}
                    </span>
                  )}
                </div>
              ) : (
                <p className="muted small">
                  {proposal?.state === "loading"
                    ? t("Die KI sucht ein Ziel …", "The AI is looking for a destination …")
                    : t("Kein Vorschlag – wähle ein Ziel.", "No suggestion – choose a destination.")}
                </p>
              )}
            </section>
            {done && (done.title || done.content) && (
              <section className="display-grid min-w-0 gap-2" aria-label={t("Vorschlag der KI", "AI proposal")}>
                <span className="inline-flex items-center gap-1 text-sm-plus font-semibold text-muted-foreground">
                  <Sparkle size={13} aria-hidden="true" /> {t("Vorschlag der KI", "AI proposal")}
                </span>
                {done.title && queue.titleText && (
                  <div className="display-grid grid-cols-2 gap-x-3 gap-y-2 rounded-md border border-border px-3 py-2.5 capture-narrow:grid-cols-1">
                    <div className="display-grid min-w-0 [align-content:start] gap-0.5">
                      <span className="muted small">{t("Bisheriger Titel", "Current title")}</span>
                      <p className="m-0 wrap-anywhere">{item.title || t("Ohne Titel", "Untitled")}</p>
                    </div>
                    <div className="display-grid min-w-0 [align-content:start] gap-0.5">
                      <span className="muted small">{t("Neuer Titel", "New title")}</span>
                      <p className="m-0 wrap-anywhere">{done.title}</p>
                    </div>
                    <label className="checkbox-label col-span-full">
                      <input type="checkbox" checked={takeTitle} onChange={(e) => setTakeTitle(e.target.checked)} />
                      {t("Neuen Titel übernehmen", "Use the new title")}
                    </label>
                  </div>
                )}
                {done.content && (
                  <div className="display-grid grid-cols-2 gap-x-3 gap-y-2 rounded-md border border-border px-3 py-2.5 capture-narrow:grid-cols-1">
                    <div className="display-grid min-w-0 [align-content:start] gap-0.5">
                      <span className="muted small">{t("Bisheriger Inhalt", "Current content")}</span>
                      <p className="m-0 max-h-[12em] overflow-auto leading-[1.5] whitespace-pre-wrap wrap-anywhere">{item.preview || t("Kein Inhalt", "No content")}</p>
                    </div>
                    <div className="display-grid min-w-0 [align-content:start] gap-0.5">
                      <span className="muted small">{t("Aufgeräumter Inhalt", "Cleaned-up content")}</span>
                      <p className="m-0 max-h-[12em] overflow-auto leading-[1.5] whitespace-pre-wrap wrap-anywhere">{done.content}</p>
                    </div>
                    <label className="checkbox-label col-span-full">
                      <input type="checkbox" checked={takeContent} onChange={(e) => setTakeContent(e.target.checked)} />
                      {t("Aufgeräumten Inhalt übernehmen (der bisherige bleibt als Version)", "Use the cleaned-up content (the current one stays as a version)")}
                    </label>
                  </div>
                )}
              </section>
            )}
            {proposal?.state === "failed" && <p className="muted small">{t("Die KI konnte keinen Vorschlag machen.", "The AI could not make a suggestion.")}</p>}
            <div className="no-select flex flex-wrap justify-end gap-2">
              <button type="button" className="button danger capture-narrow:min-h-11 capture-narrow:flex-[1_1_calc(50%-0.5rem)] capture-narrow:justify-center" onClick={() => void remove()} disabled={busy} aria-keyshortcuts="Delete">
                <Trash size={16} aria-hidden="true" />
                {t("Löschen", "Delete")}
              </button>
              <button type="button" className="button capture-narrow:min-h-11 capture-narrow:flex-[1_1_calc(50%-0.5rem)] capture-narrow:justify-center" onClick={skip} disabled={busy} aria-keyshortcuts="ArrowRight">
                <ArrowRight size={16} aria-hidden="true" />
                {t("Überspringen", "Skip")}
              </button>
              <button type="button" className="button capture-narrow:min-h-11 capture-narrow:flex-[1_1_calc(50%-0.5rem)] capture-narrow:justify-center" onClick={openPicker} disabled={busy} aria-keyshortcuts="E">
                <PencilSimple size={16} aria-hidden="true" />
                {t("Ziel ändern", "Change destination")}
              </button>
              <button
                type="button"
                className="button primary capture-narrow:min-h-11 capture-narrow:flex-[1_1_100%] capture-narrow:-order-1 capture-narrow:justify-center"
                onClick={() => void accept()}
                disabled={busy || !target || !!target.disabled}
                aria-keyshortcuts="Enter"
              >
                <Check size={16} aria-hidden="true" />
                {t("Einsortieren", "Sort in")}
              </button>
            </div>
            <p className="muted small m-0 text-right capture-narrow:hidden" aria-hidden="true">
              {t("Enter einsortieren · → überspringen · Entf löschen · E Ziel ändern · Esc schließen", "Enter sort in · → skip · Del delete · E change destination · Esc close")}
            </p>
            {skipped > 0 && <span className="sr-only">{t(`${skipped} übersprungen`, `${skipped} skipped`)}</span>}
          </>
        ) : null}
      </div>
    </Modal>
  );
}

// "Regeln": "Wenn Titel/Inhalt … enthält → Ziel", in order, edited in place;
// "Speichern" stores the whole list (inbox.rules).
function SortRules({
  rules: initial,
  destinations,
  workspaceId,
  onSaved,
  onClose,
}: {
  rules: SortRule[];
  destinations: MoveTarget[];
  workspaceId: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const [rules, setRules] = useState<SortRule[]>(initial);
  const [saving, setSaving] = useState(false);
  const open = destinations.filter((d) => !d.disabled);
  const firstTarget = open[0]?.value || "";
  const label = (d: MoveTarget) => [...d.path, d.label].join(" / ");
  const update = (index: number, patch: Partial<SortRule>) => setRules((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const moveRule = (index: number, step: number) =>
    setRules((list) => {
      const next = [...list];
      const [rule] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + step)), 0, rule);
      return next;
    });
  const complete = rules.filter((r) => r.contains.trim() && r.target);
  async function save() {
    setSaving(true);
    try {
      await api("/api/command", { action: "inbox.rules", workspaceId, rules: complete.map((r) => ({ ...r, contains: r.contains.trim() })) });
      onSaved();
      onClose();
    } catch (error) {
      reportError(error);
    } finally {
      setSaving(false);
    }
  }
  const fields: { value: RuleField; label: string }[] = [
    { value: "any", label: t("Titel oder Inhalt", "Title or content") },
    { value: "title", label: t("Titel", "Title") },
    { value: "content", label: t("Inhalt", "Content") },
  ];
  return (
    <section className="display-grid min-w-0 gap-2" aria-label={t("Regeln", "Rules")}>
      <p className="muted small m-0">
        {t(
          "Die erste passende Regel schlägt ihr Ziel vor. Mehrere Wörter mit Komma trennen: „Rechnung, Beleg“.",
          "The first matching rule suggests its destination. Separate several words with commas: “invoice, receipt”.",
        )}
      </p>
      {rules.length === 0 && <p className="muted m-0">{t("Noch keine Regeln.", "No rules yet.")}</p>}
      <ol className="m-0 display-grid list-none gap-2 p-0">
        {rules.map((rule, i) => (
          <li key={rule.id} className="flex flex-wrap items-center gap-1.5 rounded-md border border-border px-2.5 py-2">
            <span className="text-md text-muted-foreground">{t("Wenn", "If")}</span>
            <Select aria-label={t("Worin suchen", "Where to look")} value={rule.field} onChange={(e) => update(i, { field: e.target.value as RuleField })}>
              {fields.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </Select>
            <span className="text-md text-muted-foreground">{t("enthält", "contains")}</span>
            <input
              className="w-auto min-w-0 flex-[1_1_8.75rem]"
              type="text"
              aria-label={t("Enthält", "Contains")}
              maxLength={RULE_TEXT_MAX}
              value={rule.contains}
              placeholder={t("z. B. Rechnung", "e.g. invoice")}
              onChange={(e) => update(i, { contains: e.target.value })}
            />
            <span className="text-md text-muted-foreground">→</span>
            <Select aria-label={t("Ziel", "Destination")} value={rule.target} onChange={(e) => update(i, { target: e.target.value })}>
              {!open.some((d) => d.value === rule.target) && <option value={rule.target}>{t("Ziel nicht mehr verfügbar", "Destination no longer available")}</option>}
              {open.map((d) => (
                <option key={d.value} value={d.value}>
                  {label(d)}
                </option>
              ))}
            </Select>
            <span className="ml-auto inline-flex gap-0.5">
              <button type="button" className="icon-button" aria-label={t("Nach oben", "Move up")} disabled={i === 0} onClick={() => moveRule(i, -1)}>
                <ArrowUp size={15} />
              </button>
              <button type="button" className="icon-button" aria-label={t("Nach unten", "Move down")} disabled={i === rules.length - 1} onClick={() => moveRule(i, 1)}>
                <ArrowDown size={15} />
              </button>
              <button type="button" className="icon-button" aria-label={t("Regel entfernen", "Remove rule")} onClick={() => setRules((list) => list.filter((_, k) => k !== i))}>
                <X size={15} />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <div className="no-select flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="button capture-narrow:min-h-11 capture-narrow:flex-[1_1_calc(50%-0.5rem)] capture-narrow:justify-center"
          disabled={rules.length >= RULES_MAX || !firstTarget}
          onClick={() => setRules((list) => [...list, { id: newRuleId(), field: "any", contains: "", target: firstTarget }])}
        >
          <Plus size={16} aria-hidden="true" />
          {t("Regel hinzufügen", "Add rule")}
        </button>
        <button type="button" className="button capture-narrow:min-h-11 capture-narrow:flex-[1_1_calc(50%-0.5rem)] capture-narrow:justify-center" onClick={onClose}>
          {t("Abbrechen", "Cancel")}
        </button>
        <button type="button" className="button primary capture-narrow:min-h-11 capture-narrow:flex-[1_1_100%] capture-narrow:-order-1 capture-narrow:justify-center" onClick={() => void save()} disabled={saving}>
          {t("Regeln speichern", "Save rules")}
        </button>
      </div>
    </section>
  );
}
