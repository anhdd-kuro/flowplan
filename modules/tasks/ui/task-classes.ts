// The classes My tasks shares between its files (unit U4+, Tailwind): a
// row of the list (a task or a record), its parts and the bits the board's
// cards show as well. Variants: modules/ui/ui/tailwind.css ("My tasks").

// A row in a due group (.my-tasks-group li): the last three columns are
// the remove-date "×", the bell and "Verschieben nach …", wider on touch.
const ROW_BASE =
  "relative display-grid items-center border-b border-b-border [--my-task-move:1.5rem] [--my-task-clear:1.5rem] [--my-task-bell:1.5rem] tasks-touch:[--my-task-move:2.75rem] tasks-touch:[--my-task-clear:2.5rem] tasks-touch:[--my-task-bell:2.5rem] data-menu-open:bg-hover pointer-coarse:[-webkit-touch-callout:none]";
const ROW = `${ROW_BASE} py-[0.5625rem] px-1`;

// In the start page's widget (#1029) the rows always take the narrow
// arrangement – the text next to the box, below it the page or record, the
// state and the date; "⋯" for the row's menu at the end of the first line.
export const TASK_ROW_COMPACT = `${ROW_BASE} grid-cols-[auto_minmax(0,1fr)_auto_auto_var(--my-task-move)] gap-x-2 gap-y-0.5 py-1.5 px-0.5 last:border-b-0`;
export const RECORD_ROW_COMPACT = `${ROW_BASE} grid-cols-[auto_minmax(0,1fr)_var(--my-task-move)] gap-x-2 gap-y-0.5 py-1.5 px-0.5 text-[length:inherit] last:border-b-0`;

// A task: in two lines in a narrow main area (the text above, the rest below).
export const TASK_ROW = `${ROW} grid-cols-[auto_1fr_auto_auto_var(--my-task-clear)_var(--my-task-bell)_var(--my-task-move)] gap-2.5 tasks-narrow:grid-cols-[auto_minmax(0,1fr)_auto_var(--my-task-clear)_var(--my-task-bell)_var(--my-task-move)] tasks-narrow:gap-x-1.5 tasks-narrow:gap-y-2`;
// …with a status (one column more).
export const TASK_ROW_STATUS = `${ROW} grid-cols-[auto_1fr_auto_auto_auto_var(--my-task-clear)_var(--my-task-bell)_var(--my-task-move)] gap-2.5 tasks-narrow:grid-cols-[auto_minmax(0,1fr)_auto_auto_var(--my-task-clear)_var(--my-task-bell)_var(--my-task-move)] tasks-narrow:gap-x-1.5 tasks-narrow:gap-y-2`;
// A record: its title and database, the meta, "Verschieben nach …".
export const RECORD_ROW = `${ROW} grid-cols-[auto_minmax(0,1fr)_auto_var(--my-task-move)] gap-x-2.5 gap-y-1 text-md-plus records-narrow:grid-cols-[auto_minmax(0,1fr)_var(--my-task-move)] records-narrow:py-[0.6875rem]`;

// The states of a row or card (the class names stay as hooks).
export const ROW_DRAGGING = "dragging opacity-45";
export const ROW_FLASH = "flash animate-my-task-flash";
export const ROW_SELECTED = "selected bg-blue-light shadow-meeting-current";
export const ROW_DRAGGABLE = "cursor-grab";

// A row's checkbox.
export const ROW_CHECK = "size-4 accent-primary";

// The page of a task (also in "Erinnerungen"); `my-task-source` moves it.
export const TASK_PAGE =
  "my-task-page inline-flex items-center gap-1.25 max-w-[13.75rem] text-sm-plus text-secondary-text overflow-hidden text-ellipsis whitespace-nowrap hover-any:text-primary [&>:not(.my-task-page-name)]:shrink-0";
export const TASK_PAGE_NAME = "my-task-page-name min-w-0 overflow-hidden text-ellipsis";
export const TASK_SOURCE = "my-task-source hover-any:underline hover-any:underline-offset-2";

// The repeat sign after a task's or record's title.
export const TASK_REPEAT = "my-task-repeat ml-1.5 text-sm leading-none cursor-default";

// The people of a record (row and card) and "+n".
export const PEOPLE = "inline-flex items-center [&_.avatar+.avatar]:-ml-1.5 [&_.avatar+.avatar]:shadow-avatar-ring";
export const PEOPLE_MORE = "ml-1 text-muted-foreground text-xs-plus";

// The workspace of a task or record in "Alle Arbeitsbereiche": after the
// text, in a record's main part or in a card's meta.
const WORKSPACE =
  "my-task-workspace inline-flex items-center gap-1 max-w-[11.25rem] py-px pl-0.5 pr-[0.4375rem] rounded-control bg-hover text-secondary-text text-xs-plus font-medium leading-[1.125rem] [&>span:last-child]:overflow-hidden [&>span:last-child]:text-ellipsis [&>span:last-child]:whitespace-nowrap";
export const WORKSPACE_IN = {
  text: `${WORKSPACE} ml-2 align-[0.0625rem]`,
  record: `${WORKSPACE} ml-0 align-[0.0625rem] [justify-self:start]`,
  card: `${WORKSPACE} ml-0 align-[0]`,
} as const;
// A workspace's letter or icon at 18px (in the label and the chips above the list).
export const WORKSPACE_LETTER =
  "[&_.workspace-letter.small]:size-4.5 [&_.workspace-letter.small]:rounded-[0.3125rem] [&_.workspace-letter.small]:text-2xs [&_.workspace-letter.small]:flex-none [&_.workspace-letter.small_svg]:size-3";

// A task in a record's document (#1027): "Database › Record" in the place
// of the page's label. Both names are cut with an ellipsis, the database
// first: the record says more.
export const TASK_WHERE =
  "my-task-where inline-flex items-center gap-1 min-w-0 text-sm-plus text-secondary-text [&>.my-task-page]:flex-[0_3_auto] [&>.my-task-page]:min-w-[2.5em] [&>.my-task-page]:max-w-none";
export const TASK_WHERE_SEP = "my-task-where-sep flex-none text-muted-foreground";
export const TASK_RECORD =
  "my-task-record inline-flex flex-[0_1_auto] items-center gap-1.25 min-w-0 text-foreground text-[length:inherit] whitespace-nowrap hover-any:text-primary hover-any:underline hover-any:underline-offset-2 [&>*]:shrink-0 [&>.my-task-record-name]:shrink [&>.my-task-record-name]:min-w-0 [&>.my-task-record-name]:overflow-hidden [&>.my-task-record-name]:text-ellipsis";

// The repeat, reminder and due date a new task's text sets.
export const DRAFT_CHIP =
  "inline-flex items-center gap-1 shrink-0 py-0.5 px-2 rounded-control bg-blue-light text-accent-strong text-sm whitespace-nowrap";

// A group's heading (list) and a column's (board).
export const GROUP_HEADING = "flex items-baseline gap-2 text-sm font-[650] tracking-[0.06em] uppercase";

// A checkbox with its text in "Filter" and "Eigenschaften".
export const DONE_LABEL = "my-tasks-done flex flex-row items-center gap-2 m-0 font-normal text-secondary-text";
