"use client";
// What a row of My tasks changes: a task in its document (task.update,
// task.delete), a record in its database (row.update, row.repeat, row.delete,
// task.complete as the widgets do it). Shown at once (modules/tasks/optimistic.ts);
// a refusal puts the row back as it was and the toast shows the server's message.
import { useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { api } from "@/modules/ui/ui/ui";
import { showUndo } from "@/modules/ui/ui/toast";
import { DURATION, EASE_OUT, prefersReducedMotion } from "@/modules/ui/motion";
import { isClosedStatus, type TaskStatus } from "@/modules/document-model/task-status";
import { formatTaskRepeat, type TaskRepeat } from "@/modules/document-model/task-repeat";
import { optimistic } from "@/modules/tasks/optimistic";
import { recordRuleOf } from "@/modules/tasks/my-task-repeat";
import type { RemovedTask } from "@/modules/tasks/doc-task-remove";
import { taskTicked } from "@/modules/notifications/task-done-sound-client";
import { useT } from "@/modules/i18n/ui/i18n";
import { recordKey, sameRecord, sameTask, taskKey, today, type Others, type Task } from "./my-tasks-data";
import type { RecordsResult, TaskRecord } from "./my-records";

const errorText = (e: unknown) => (e as Error).message;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function useTaskActions({
  done,
  list,
  setTasks,
  setOthers,
  setRecords,
  reloadTasks,
  reloadRecords,
  onChanged,
  onError,
}: {
  // "Erledigte zeigen": a task ticked off stays in the list.
  done: boolean;
  list: RefObject<HTMLElement | null>;
  setTasks: Dispatch<SetStateAction<Task[] | null>>;
  setOthers: Dispatch<SetStateAction<Others>>;
  setRecords: Dispatch<SetStateAction<RecordsResult | null>>;
  reloadTasks: () => Promise<void>;
  reloadRecords: () => Promise<void>;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState("");
  // Tasks just ticked off stay in their group, struck through, until they
  // have folded away (height and opacity) – then the reload drops them.
  const [settling, setSettling] = useState<Set<string>>(new Set());
  const settle = (key: string, on: boolean) =>
    setSettling((s) => {
      const n = new Set(s);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });
  // Lets the struck-through task be seen briefly, then folds it away.
  async function foldAway(key: string) {
    const el = list.current?.querySelector<HTMLElement>(`li[data-task-key="${CSS.escape(key)}"]`);
    if (!el || prefersReducedMotion() || typeof el.animate !== "function") return;
    await new Promise((resolve) => setTimeout(resolve, 350));
    if (!el.isConnected) return;
    el.style.overflow = "clip";
    await el
      .animate(
        [
          { height: `${el.offsetHeight}px`, opacity: 1 },
          { height: "0px", paddingTop: "0px", paddingBottom: "0px", borderBottomWidth: "0px", opacity: 0 },
        ],
        { duration: DURATION.slow, easing: EASE_OUT, fill: "forwards" },
      )
      // Cancelled (the row was drawn anew): the reload follows anyway.
      .finished.catch(() => {});
  }
  const putTask = (task: Task, value: Partial<Task>) => {
    setTasks((all) => all?.map((x) => (sameTask(x, task) ? { ...x, ...value } : x)) || null);
    setOthers((all) => all.map((w) => ({ ...w, tasks: w.tasks.map((x) => (sameTask(x, task) ? { ...x, ...value } : x)) })));
  };
  const putRecord = (record: TaskRecord, value: Partial<TaskRecord>) =>
    setRecords((r) => r && { ...r, records: r.records.map((x) => (sameRecord(x, record) ? { ...x, ...value } : x)) });
  // One change of a row: shown at once, sent, then the list loads again.
  // `leaving`: ticked off while completed ones are hidden – it folds away first.
  const send = async (key: string, step: { apply: () => void; undo: () => void; commit: () => Promise<unknown>; reload: () => Promise<void>; leaving?: boolean }) => {
    const leaving = !!step.leaving;
    setBusy(key);
    if (leaving) settle(key, true);
    const sent = await optimistic({
      key: `task:${key}`,
      apply: step.apply,
      commit: step.commit,
      rollback: () => {
        step.undo();
        if (leaving) settle(key, false);
      },
      onError: (e) => onError(errorText(e)),
    });
    try {
      if (sent) {
        if (leaving) await foldAway(key);
        await step.reload();
        onChanged();
      }
    } finally {
      setBusy("");
      if (leaving) settle(key, false);
    }
  };
  const taskTarget = (task: Task) => ({ pageId: task.pageId, rowId: task.rowId, index: task.index, text: task.text });

  const change = async (task: Task, patch: { checked?: boolean; due?: string | null; status?: TaskStatus }) => {
    // A state (#882) decides whether it is closed, as in the document.
    const applied = patch.status ? { ...patch, checked: isClosedStatus(patch.status) } : patch.checked !== undefined ? { ...patch, status: patch.checked ? "done" as const : "open" as const } : patch;
    // A short chime when it becomes done (#960) – still inside the click.
    if (applied.checked === true && !task.checked) taskTicked(true);
    await send(taskKey(task), {
      leaving: applied.checked === true && !done && !task.checked,
      apply: () => putTask(task, applied),
      undo: () => putTask(task, { checked: task.checked, due: task.due, status: task.status }),
      commit: () =>
        api("/api/command", {
          action: "task.update",
          ...taskTarget(task),
          ...patch,
          // A task repeating "nach Erledigung" counts from my today.
          ...((patch.checked || patch.status === "done") && task.repeat ? { today: today() } : {}),
        }),
      reload: reloadTasks,
    });
  };
  // "Titel bearbeiten" (#962): the task's new text in its line in the
  // document; a refusal (no edit rights, a locked page, the document changed
  // meanwhile) puts the old text back.
  const renameTask = (task: Task, newText: string) =>
    send(taskKey(task), {
      apply: () => putTask(task, { text: newText }),
      undo: () => putTask(task, { text: task.text }),
      commit: () => api("/api/command", { action: "task.update", ...taskTarget(task), newText }),
      reload: reloadTasks,
    });
  // A record's new title: its title property through row.update with its
  // version, like editing the cell in its database (field rights, workflow).
  const renameRecord = async (record: TaskRecord, title: string) => {
    if (!record.titleField) return;
    await send(recordKey(record), {
      apply: () => putRecord(record, { title }),
      undo: () => putRecord(record, { title: record.title }),
      commit: () =>
        api("/api/command", { action: "row.update", pageId: record.pageId, rowId: record.rowId, version: record.version, cells: { [record.titleField!]: title } }),
      reload: reloadRecords,
    });
  };
  // A record is ticked off the way the home and phone widgets do it
  // (modules/mobile/mobile-widget-actions.ts, task.complete): its checkbox, or the
  // first "done" option of its status – and back to the first open one.
  // Without the right to edit, the server refuses and it springs back.
  const tick = async (record: TaskRecord, checked: boolean) => {
    // A short chime when it becomes done (#960) – still inside the click.
    if (checked && !record.done) taskTicked(true);
    await send(recordKey(record), {
      leaving: checked && !done && !record.done,
      apply: () => putRecord(record, { done: checked }),
      undo: () => putRecord(record, { done: record.done }),
      commit: () => api("/api/home/action", { action: "task.complete", source: "row", pageId: record.pageId, rowId: record.rowId, done: checked }),
      reload: reloadRecords,
    });
  };
  // The board moved a record to another day (#564): its due date property
  // through row.update, with the record's version – the same checks as
  // editing the cell in its database (field rights, private records).
  const moveRecord = async (record: TaskRecord, due: string | null) => {
    if (!record.dueField) return;
    await send(recordKey(record), {
      apply: () => putRecord(record, { due }),
      undo: () => putRecord(record, { due: record.due }),
      commit: () =>
        api("/api/command", { action: "row.update", pageId: record.pageId, rowId: record.rowId, version: record.version, cells: { [record.dueField!]: due ?? "" } }),
      reload: reloadRecords,
    });
  };
  // A record's status (#882): through row.update with its version, like
  // editing the cell in its database (workflow, field rights).
  const setRecordStatus = (record: TaskRecord, field: string, option: { name: string; color: TaskRecord["statusColor"] }) =>
    send(recordKey(record), {
      apply: () => putRecord(record, { status: option.name, statusColor: option.color }),
      undo: () => putRecord(record, { status: record.status, statusColor: record.statusColor }),
      commit: () => api("/api/command", { action: "row.update", pageId: record.pageId, rowId: record.rowId, version: record.version, cells: { [field]: option.name } }),
      reload: reloadRecords,
    });
  // "Aufgabe löschen" (#882): out of its document at once, "Rückgängig"
  // puts it back where it was (task.restore).
  const removeTask = async (task: Task) => {
    const label = task.text || t("Ohne Text", "No text");
    setBusy(taskKey(task));
    setTasks((all) => all?.filter((x) => !sameTask(x, task)) || null);
    setOthers((all) => all.map((w) => ({ ...w, tasks: w.tasks.filter((x) => !sameTask(x, task)) })));
    try {
      const { removed } = await api<{ removed: RemovedTask | null }>("/api/command", { action: "task.delete", ...taskTarget(task) });
      if (removed)
        showUndo(t(`„${label}“ gelöscht`, `“${label}” deleted`), async () => {
          try {
            await api("/api/command", { action: "task.restore", pageId: task.pageId, rowId: task.rowId, removed });
          } catch (e) {
            onError(errorText(e));
          }
          await reloadTasks();
          onChanged();
        });
      onChanged();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy("");
      await reloadTasks();
    }
  };
  // "In den Papierkorb" (#882): row.delete, as the record menu does
  // elsewhere; "Rückgängig" takes it out of the trash again.
  const trashRecord = async (record: TaskRecord) => {
    const name = record.title.trim();
    setBusy(recordKey(record));
    setRecords((r) => r && { ...r, records: r.records.filter((x) => !sameRecord(x, record)) });
    try {
      await api("/api/command", { action: "row.delete", pageId: record.pageId, rowId: record.rowId });
      showUndo(
        name ? t(`„${name}“ in den Papierkorb gelegt`, `“${name}” moved to the trash`) : t("Eintrag in den Papierkorb gelegt", "Record moved to the trash"),
        async () => {
          try {
            await api("/api/command", { action: "row.trash.restore", trashId: record.rowId });
          } catch (e) {
            onError(errorText(e));
          }
          await reloadRecords();
          onChanged();
        },
      );
      onChanged();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy("");
      await reloadRecords();
    }
  };
  // "Wiederholen …" (#978): a task's rule in its line (task.update; a task
  // without a date gets its first one), a record's through row.repeat on
  // the date property its rule moves (else its due date property), with
  // its version – the same checks as in the editor and the record view.
  // Resolves whether it was saved (the dialog stays open otherwise).
  const saved = async (key: string, commit: () => Promise<unknown>, reload: () => Promise<void>) => {
    setBusy(key);
    try {
      await commit();
      await reload();
      onChanged();
      return true;
    } catch (e) {
      onError(errorText(e));
      return false;
    } finally {
      setBusy("");
    }
  };
  const setTaskRepeat = (task: Task, rule: TaskRepeat | null) =>
    saved(
      taskKey(task),
      () => api("/api/command", { action: "task.update", ...taskTarget(task), repeat: rule ? formatTaskRepeat(rule) : null, today: today() }),
      reloadTasks,
    );
  const setRecordRepeat = async (record: TaskRecord, rule: TaskRepeat | null) => {
    const field = record.repeatField || record.dueField;
    if (!field || record.version === undefined) return false;
    return saved(
      recordKey(record),
      () => api("/api/command", { action: "row.repeat", pageId: record.pageId, rowId: record.rowId, version: record.version, repeat: recordRuleOf(rule, field, zone()) }),
      reloadRecords,
    );
  };
  return { busy, settling, change, renameTask, renameRecord, tick, moveRecord, setRecordStatus, removeTask, trashRecord, setTaskRepeat, setRecordRepeat };
}
