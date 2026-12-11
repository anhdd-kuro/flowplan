// The open tasks of a journal day's document. Cut verbatim out of
// ./journal-document.ts, which re-exports it, so the AI's journal summary
// reads them without the day document's live channel.
import type { Node as PMNode } from "@tiptap/pm/model";

// A task without anything in it (nor in its subtasks): not carried over.
export const emptyTask = (task: PMNode) => {
  if (task.textContent.trim()) return false;
  let atom = false;
  task.descendants((node) => {
    if (node.isAtom && node.type.name !== "hardBreak") atom = true;
    return !atom;
  });
  return !atom;
};
// Open tasks – unchecked: also in progress, deferred and with another
// Obsidian symbol, not done or cancelled (modules/document-model/task-status.ts); nested
// tasks travel with their parent task. Empty tasks stay where they are.
export function openTasks(doc: PMNode) {
  const tasks: PMNode[] = [];
  doc.descendants((node) => {
    if (node.type.name !== "taskItem") return true;
    if (node.attrs.checked) return true;
    if (!emptyTask(node)) tasks.push(node);
    return false;
  });
  return tasks;
}
