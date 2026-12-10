// The Tailwind classes several parts of the workflow pages share (unit U4+;
// the rules of the old workflow.css they replace are in
// .claude/skills/sync-upstream/rewrites.json).
import { cn } from "@/modules/ui/cn";

// A text field of the side panel and the dialogs: the inherited font at the
// size of the scale, the frame of the builder (.wf-panel input…, .wf-dialog input…).
export const PANEL_FIELDS = cn(
  "[&_input[type=text]]:w-full [&_input[type=text]]:min-w-0 [&_input[type=text]]:px-2.25 [&_input[type=text]]:py-1.5 [&_input[type=text]]:border [&_input[type=text]]:border-border [&_input[type=text]]:rounded-[0.4375rem] [&_input[type=text]]:bg-background [&_input[type=text]]:text-foreground [&_input[type=text]]:font-wf-field",
  "[&_input:not([type])]:w-full [&_input:not([type])]:min-w-0 [&_input:not([type])]:px-2.25 [&_input:not([type])]:py-1.5 [&_input:not([type])]:border [&_input:not([type])]:border-border [&_input:not([type])]:rounded-[0.4375rem] [&_input:not([type])]:bg-background [&_input:not([type])]:text-foreground [&_input:not([type])]:font-wf-field",
  "[&_input[type=number]]:w-full [&_input[type=number]]:min-w-0 [&_input[type=number]]:px-2.25 [&_input[type=number]]:py-1.5 [&_input[type=number]]:border [&_input[type=number]]:border-border [&_input[type=number]]:rounded-[0.4375rem] [&_input[type=number]]:bg-background [&_input[type=number]]:text-foreground [&_input[type=number]]:font-wf-field",
  "[&_input[type=time]]:w-full [&_input[type=time]]:min-w-0 [&_input[type=time]]:px-2.25 [&_input[type=time]]:py-1.5 [&_input[type=time]]:border [&_input[type=time]]:border-border [&_input[type=time]]:rounded-[0.4375rem] [&_input[type=time]]:bg-background [&_input[type=time]]:text-foreground [&_input[type=time]]:font-wf-field",
  "[&_textarea]:w-full [&_textarea]:min-w-0 [&_textarea]:px-2.25 [&_textarea]:py-1.5 [&_textarea]:border [&_textarea]:border-border [&_textarea]:rounded-[0.4375rem] [&_textarea]:bg-background [&_textarea]:text-foreground [&_textarea]:font-wf-field [&_textarea]:resize-y [&_textarea]:min-h-0",
);
export const DIALOG_FIELDS = cn(
  "[&_input[type=text]]:w-full [&_input[type=text]]:min-w-0 [&_input[type=text]]:px-2.25 [&_input[type=text]]:py-1.5 [&_input[type=text]]:border [&_input[type=text]]:border-border [&_input[type=text]]:rounded-[0.4375rem] [&_input[type=text]]:bg-background [&_input[type=text]]:text-foreground [&_input[type=text]]:font-wf-field",
  "[&_input:not([type])]:w-full [&_input:not([type])]:min-w-0 [&_input:not([type])]:px-2.25 [&_input:not([type])]:py-1.5 [&_input:not([type])]:border [&_input:not([type])]:border-border [&_input:not([type])]:rounded-[0.4375rem] [&_input:not([type])]:bg-background [&_input:not([type])]:text-foreground [&_input:not([type])]:font-wf-field",
  "[&_textarea]:w-full [&_textarea]:min-w-0 [&_textarea]:px-2.25 [&_textarea]:py-1.5 [&_textarea]:border [&_textarea]:border-border [&_textarea]:rounded-[0.4375rem] [&_textarea]:bg-background [&_textarea]:text-foreground [&_textarea]:font-wf-field [&_textarea]:min-h-0",
);

// A dialog of the workflow pages (its status tints, fields and subheadings).
export const DIALOG = cn("wf-dialog wf-tints flex flex-col gap-3 [&_h3]:mt-1 [&_h3]:mb-0 [&_h3]:mx-0 [&_h3]:text-md [&_h3]:text-secondary-text", DIALOG_FIELDS);

// A field: its label above, the control below.
export const FIELD = cn("flex min-w-0 flex-col gap-1");
// A field's label. As a <label> it keeps the inherited weight of the kept
// rule `:is(.workflow-page, .wf-dialog) label` (workflow.css), which beat the
// label's own weight.
export const FIELD_LABEL = cn("block text-sm text-secondary-text");
export const FIELD_CAPTION = cn("text-sm font-semibold text-secondary-text");
// selectable: the old class ended in "-error" (the select-text rule of globals.css).
export const FIELD_ERROR = cn("selectable text-sm text-wf-fail");

// A field with placeholders (template-input.tsx finds it by wf-template).
export const TEMPLATE = cn(
  "wf-template relative flex min-w-0 flex-col gap-1",
  "[&_input]:w-full [&_input]:min-w-0 [&_input]:px-2.25 [&_input]:py-1.5 [&_input]:border [&_input]:border-border [&_input]:rounded-[0.4375rem] [&_input]:bg-background [&_input]:text-foreground [&_input]:font-wf-field",
  "[&_textarea]:w-full [&_textarea]:min-w-0 [&_textarea]:px-2.25 [&_textarea]:py-1.5 [&_textarea]:border [&_textarea]:border-border [&_textarea]:rounded-[0.4375rem] [&_textarea]:bg-background [&_textarea]:text-foreground [&_textarea]:font-wf-field [&_textarea]:resize-y [&_textarea]:box-border [&_textarea]:min-h-16",
);
export const TEMPLATE_ROW = cn("flex items-start gap-1 [&>:first-child]:flex-1");

// A checkbox or radio with its text in one row.
export const CHECK = cn("flex flex-row items-center gap-2 text-md-plus [&_input]:w-auto");
// Controls in one row, wrapping (wf-inline: a block centres them, see config-form.tsx).
export const INLINE = cn("wf-inline flex flex-wrap items-end gap-2 *:min-w-0");
// A group of fields (a fieldset); nested, it is indented.
// wf-list and wf-checks are the same without the indent.
export const GROUP = cn("wf-group m-0 flex min-w-0 flex-col gap-2 [border:0] p-0 [&>legend]:text-sm [&>legend]:font-semibold [&>legend]:text-secondary-text [&_.wf-group]:border-s-2 [&_.wf-group]:border-s-border [&_.wf-group]:ps-2.5");
export const LIST_GROUP = cn("m-0 flex min-w-0 flex-col gap-2 [border:0] p-0 [&>legend]:text-sm [&>legend]:font-semibold [&>legend]:text-secondary-text");
export const CHECKS = cn(LIST_GROUP, "gap-1");

// The findings of the check: a warning, or an error.
export const ISSUES = cn("m-0 flex list-none flex-col gap-1.5 p-0");
export const ISSUE = cn("flex items-start gap-1.75 rounded-[0.5rem] bg-wf-warn-bg px-2.25 py-1.75 text-md text-foreground [&>svg]:mt-0.5 [&>svg]:flex-none [&>svg]:text-wf-warn");
export const ISSUE_ERROR = cn("bg-wf-fail-bg [&>svg]:text-wf-fail");

// The error of a step or a run; the hook wf-step-error last, for the
// [class$="-error"] select-text rule of globals.css.
export const STEP_ERROR = cn("mx-0 my-1.5 text-wf-fail wrap-anywhere wf-step-error");

// A small framed note: who a workflow runs as, a warning.
export const NOTE_BOX = cn("m-0 rounded-[0.5rem] bg-blue-light px-2.75 py-2.25 text-md-plus text-foreground");
export const WARNING_BOX = cn(NOTE_BOX, "bg-wf-warn-bg");

// A pill: "inline", "untrusted" and the like.
export const INLINE_BADGE = cn("inline-flex items-center gap-0.75 rounded-[62.4375rem] bg-blue-light px-1.75 text-xs-plus font-[550] text-accent-strong no-select");

// A step's input and output (the side panel, a run's timeline).
export const IO_HEADING = cn("mx-0 mt-2.5 mb-1 text-sm text-secondary-text");
export const IO_PRE = cn("m-0 max-h-65 overflow-auto rounded-[0.375rem] bg-surface p-2 text-xs-plus whitespace-pre-wrap wrap-anywhere");

// A database rule (database-automations.tsx and its action fields): a row
// of controls sharing the width; a word between them and the buttons keep
// their size (automation-word marks the word).
export const RULE_ROW = cn("flex flex-wrap items-center gap-1.5 *:min-w-0 *:flex-[1_1_8.75rem] [&>.automation-word]:flex-none [&>.icon-button]:flex-none");
// "Create a record" and "Create a task": label and field on one line, the
// labels in a column of one width, the hint below the field (one column on
// a phone).
export const RULE_CREATE = cn("display-grid gap-2 [&_input[type=number]]:max-w-27.5 [&_p]:m-0 [&_p]:text-sm [.modal_&_p.muted]:text-md");
export const RULE_CREATE_ROW = cn(
  "mb-0 display-grid grid-cols-[9.375rem_minmax(0,1fr)] flex-wrap [align-items:start] gap-x-3 gap-y-1 *:min-w-0 *:flex-[1_1_8.75rem] [&>.icon-button]:flex-none phone-sheet:grid-cols-[minmax(0,1fr)]",
);
export const RULE_CREATE_TEXT = cn("flex min-h-10 items-center font-medium phone-sheet:min-h-0");
export const RULE_CREATE_HINT = cn("col-start-2 phone-sheet:col-start-1");
