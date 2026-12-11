// The menu of a task's avatar in the editor (#998, modules/editor-kit/task-due-plugin.ts),
// loaded on first use: who the task is given to and "Zuweisung entfernen".
// Another person is given the task with "@" in its line.
import { tr } from "@/modules/i18n/locale-tag";
import { withoutTaskAssignee } from "@/modules/document-model/task-assignee";
import type { EditorView } from "@tiptap/pm/view";
import { openTaskPopover } from "./task-popover";

export function assigneeMenu(view: EditorView, pos: number, userId: string, name: string, anchor: HTMLElement) {
  const popover = openTaskPopover(view, pos, anchor, {
    className: "task-due-popover task-assignee-popover",
    label: tr("Zugewiesene Person", "Assignee"),
    width: 260,
  });
  if (!popover) return;
  const { box, task, patch, finish } = popover;
  const label = document.createElement("span");
  label.className = "task-assignee-name";
  label.textContent = name;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "task-due-remove";
  remove.textContent = tr("Zuweisung entfernen", "Remove assignee");
  box.append(label, remove);
  remove.addEventListener("click", (event) => {
    event.preventDefault();
    const node = task();
    if (node) patch({ assignees: withoutTaskAssignee(node.attrs.assignees, userId) });
    finish(true);
  });
  remove.focus();
}
