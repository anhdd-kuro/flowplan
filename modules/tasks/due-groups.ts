// Groups by due date for "Meine Aufgaben": tasks from documents and records
// from databases (modules/tasks/ui/my-tasks.tsx, modules/tasks/ui/my-records.tsx).
import { localToday } from "../document-model/task-due";
import { FOLDABLE_GROUPS } from "../shared/my-tasks-folded";
import { columnOf } from "./board-due";

// Group names are German keys; shown in the reader's language.
export const dueGroupName = (name: string, t: (de: string, en: string) => string) =>
  ({
    Überfällig: t("Überfällig", "Overdue"),
    Heute: t("Heute", "Today"),
    "Nächste 7 Tage": t("Nächste 7 Tage", "Next 7 days"),
    Später: t("Später", "Later"),
    "Ohne Datum": t("Ohne Datum", "No date"),
    Erledigt: t("Erledigt", "Completed"),
  })[name] ?? name;
// The groups in their fixed order (the keys of modules/shared/my-tasks-folded.ts),
// the open items in the board's columns (modules/tasks/board-due.ts columnOf).
export function groupByDue<T extends { checked: boolean; due: string | null }>(items: T[], today = localToday()) {
  const groups = FOLDABLE_GROUPS.map((name): [string, T[]] => [name, []]);
  const at = (name: string) => groups.find(([n]) => n === name)![1];
  for (const item of items) at(item.checked ? "Erledigt" : columnOf(item.due, today)).push(item);
  return groups.filter(([, list]) => list.length);
}
