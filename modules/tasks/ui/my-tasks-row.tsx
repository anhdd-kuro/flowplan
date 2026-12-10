"use client";
// A task's row in My tasks – the counterpart of a record's RecordRow
// (modules/tasks/ui/my-records.tsx) – and the tools both rows end with:
// the drag handle and "Verschieben nach …" (#864).
import type { LiHTMLAttributes, ReactNode } from "react";
import { CalendarBlank, DotsSixVertical, X } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { PageIcon } from "@/modules/ui/ui/ui";
import { dueLabel, dueState } from "@/modules/document-model/task-due";
import { parseTaskRepeat, taskRepeatText } from "@/modules/document-model/task-repeat";
import { statusName, type TaskStatus } from "@/modules/document-model/task-status";
import { TaskStatusIcon } from "@/modules/editor-kit/ui/task-status-menu";
import { canDrag } from "@/modules/tasks/board-due";
import { MoveToButton } from "./move-to-menu";
import { TaskTitleEdit } from "./task-title-edit";
import type { TaskMenuRow } from "./my-task-menu";
import type { TitleEditing } from "./my-records";
import { ROW_CHECK, TASK_PAGE, TASK_PAGE_NAME, TASK_REPEAT, TASK_ROW, TASK_ROW_STATUS, TASK_SOURCE } from "./task-classes";
import type { Mover, Task } from "./my-tasks-data";

// The drag handle left of a row (mouse and pen), shown while hovered or dragged.
const HANDLE =
  "my-task-handle absolute top-1/2 left-[-1.375rem] flex items-center justify-center w-4.5 h-6 rounded-[0.25rem] text-muted-foreground opacity-0 [translate:0_-50%] cursor-grab [transition:opacity_0.12s_ease] motion-reduce:[transition:none] [li:hover>&]:opacity-100 [li.dragging>&]:opacity-100 hover-any:bg-hover hover-any:text-foreground";
// "Verschieben nach …" of a row: in the last column, on hover only with a mouse.
const ROW_MOVE =
  "my-task-move row-1 col-[-2] size-6 text-muted-foreground hover-any:text-foreground focus-visible:text-foreground aria-expanded:text-foreground pointer-fine-hover:[li:not(:hover,:focus-within)>&:not([aria-expanded=true])]:opacity-0 tasks-touch:size-11 tasks-touch:-my-2.5";

// The handle (hover, mouse and pen only) and "Verschieben nach …" of a row.
// `record`: in a record's row, whose "Verschieben nach …" stays in the first line.
export function RowTools({
  m,
  title,
  record = false,
  phone,
  expanded,
  onMoveMenu,
}: {
  m: Mover;
  title: string;
  record?: boolean;
  phone: boolean;
  expanded: boolean;
  onMoveMenu: (button: HTMLElement) => void;
}) {
  const t = useT();
  return (
    <>
      {!phone && canDrag(m) && (
        <span className={HANDLE} aria-hidden="true" title={t("Ziehen, um das Datum zu ändern", "Drag to change the date")}>
          <DotsSixVertical size={14} weight="bold" />
        </span>
      )}
      {m.movable && !m.checked && (
        <MoveToButton title={title} className={record ? ROW_MOVE : `${ROW_MOVE} tasks-narrow:row-2`} disabled={m.busy} expanded={expanded} onOpen={onMoveMenu} />
      )}
    </>
  );
}

export function TaskRow({
  task,
  taskKey: key,
  checked,
  busy,
  settling,
  fresh,
  onChange,
  onOpen,
  onSource,
  workspace,
  row,
  menu,
  menuOpen,
  editTitle,
  bell,
  children,
}: {
  task: Task;
  taskKey: string;
  checked: boolean;
  busy: boolean;
  settling: boolean;
  // Given to me since I last looked: "Neu" (#208).
  fresh: boolean;
  onChange: (patch: { checked?: boolean; due?: string | null }) => void;
  onOpen: () => void;
  // "In Seite verschieben …" (#969): only when the person may move it.
  onSource?: () => void;
  workspace?: ReactNode;
  row?: Pick<LiHTMLAttributes<HTMLLIElement>, "draggable" | "onDragStart" | "onDragEnd" | "className">;
  menu: TaskMenuRow;
  menuOpen: boolean;
  // "Titel bearbeiten" (#962): only when the person may change the text.
  editTitle?: TitleEditing;
  bell?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const status: TaskStatus | null = task.status && task.status !== "open" && task.status !== "done" && !settling ? task.status : null;
  const rule = parseTaskRepeat(task.repeat);
  const repeat = rule ? taskRepeatText(rule, t) : "";
  return (
    <li
      data-task-key={key}
      {...menu}
      data-menu-open={menuOpen || undefined}
      className={[status ? TASK_ROW_STATUS : TASK_ROW, checked && "checked", row?.className].filter(Boolean).join(" ")}
      draggable={row?.draggable}
      onDragStart={row?.onDragStart}
      onDragEnd={row?.onDragEnd}
    >
      <input
        type="checkbox"
        className={`${ROW_CHECK} tasks-narrow:row-1 tasks-narrow:col-1 tasks-narrow:[align-self:start] tasks-narrow:mr-[0.4375rem]`}
        aria-label={`${task.text} erledigt`}
        checked={checked}
        disabled={busy}
        onChange={(e) => onChange({ checked: e.target.checked })}
      />
      <span
        className="my-task-text tasks-narrow:row-1 tasks-narrow:col-[2/-1] tasks-narrow:min-w-0 tasks-narrow:wrap-anywhere"
        // #962: a double click edits it in place (mouse and pen).
        onDoubleClick={
          editTitle && !editTitle.editing
            ? (e) => {
                e.preventDefault();
                window.getSelection()?.removeAllRanges();
                editTitle.start();
              }
            : undefined
        }
      >
        {editTitle?.editing ? (
          <TaskTitleEdit
            value={task.text}
            label={t(`Text von „${task.text || "Ohne Text"}“`, `Text of “${task.text || "No text"}”`)}
            onSave={editTitle.save}
            onCancel={editTitle.cancel}
          />
        ) : (
          task.text || t("Ohne Text", "No text")
        )}
        {fresh && !checked && (
          <span
            className="inline-block ml-2 py-px px-1.5 rounded-full bg-blue-tint text-primary text-xs font-[650] align-[0.0625rem]"
            title={t("Dir gegeben seit deinem letzten Besuch hier", "Given to you since your last visit here")}>
            {t("Neu", "New||task")}
          </span>
        )}
        {repeat && (
          <span className={TASK_REPEAT} role="img" aria-label={repeat} title={repeat}>
            🔁
          </span>
        )}
        {workspace}
      </span>
      {status && (
        <span
          className="my-task-status inline-flex items-center gap-1.25 shrink-0 text-sm text-secondary-text [&_.task-status-icon]:size-3.25 [&_.task-status-icon::after]:size-3.25 tasks-narrow:row-2 tasks-narrow:col-[-6]"
          data-status={status}
        >
          <TaskStatusIcon status={status} />
          {statusName(t, status)}
        </span>
      )}
      <button
        type="button"
        className={`${TASK_PAGE}${onSource ? ` ${TASK_SOURCE}` : ""} tasks-narrow:row-2 tasks-narrow:col-[1/3] tasks-narrow:[justify-self:end] tasks-narrow:max-w-full tasks-touch:min-h-10 tasks-touch:-my-2.5`}
        // #969: the source label moves the task to another page (click or
        // right click); read-only tasks keep opening their page.
        title={onSource ? t("In Seite verschieben …", "Move to page …") : undefined}
        aria-haspopup={onSource ? "dialog" : undefined}
        onClick={() => (onSource ? onSource() : onOpen())}
        onContextMenu={
          onSource
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                onSource();
              }
            : undefined
        }
      >
        <PageIcon name={task.icon} size={14} />
        <span className={TASK_PAGE_NAME}>{task.title || t("Ohne Titel", "Untitled")}</span>
      </button>
      <label
        className={`task-due ${task.due ? `task-due-${dueState(task.due, task.checked)}` : "task-due-add opacity-55 border-dashed hover-any:opacity-100"} relative m-0 tasks-narrow:row-2 tasks-narrow:col-[-5]`}
      >
        {task.due ? (
          <>
            <CalendarBlank className="task-due-icon" size={12} aria-hidden="true" />
            {dueLabel(task.due)}
          </>
        ) : (
          t("+ Datum", "+ Date")
        )}
        <input
          type="date"
          className="absolute inset-0 opacity-0 w-full cursor-pointer tasks-touch:inset-x-[-0.25rem] tasks-touch:inset-y-[-0.625rem]"
          aria-label={t(`Fälligkeit von ${task.text}`, `Due date of ${task.text}`)}
          value={task.due || ""}
          disabled={busy}
          // The input lies invisible over the whole pill; Chrome and Edge
          // open their calendar only from the small icon at its right edge
          // and otherwise just focus a date field, so most clicks did
          // nothing (#863). Open the calendar on any click.
          onClick={(e) => {
            try {
              e.currentTarget.showPicker();
            } catch {
              /* not allowed here (or no support): the browser's own behaviour */
            }
          }}
          onChange={(e) => onChange({ due: e.target.value || null })}
        />
      </label>
      {task.due && (
        <button
          type="button"
          className="icon-button col-[-4] tasks-narrow:row-2 tasks-touch:size-10 tasks-touch:-my-2.5"
          aria-label={t(`Fälligkeit von ${task.text} entfernen`, `Remove due date of ${task.text}`)}
          title={t("Datum entfernen", "Remove date")}
          disabled={busy}
          onClick={() => onChange({ due: null })}
        >
          <X size={13} />
        </button>
      )}
      {bell}
      {children}
    </li>
  );
}
