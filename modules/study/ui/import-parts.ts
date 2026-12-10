// Classes the three card wizards share (unit U4+, study part 4: import.tsx,
// anki-import.tsx, ai-cards.tsx; were .study-import-* of app/study.css).
// study-import-preview and study-import-errors stay as hooks of the browser
// specs and the gallery.

// The dialog's column of sections.
export const IMPORT_BODY = "flex flex-col gap-3";
// A label above its text area.
export const IMPORT_TEXT = "display-grid gap-1";
// The text area of pasted cards.
export const IMPORT_TEXTAREA = "w-full [font-family:var(--font-mono,ui-monospace,monospace)] text-md [tab-size:4] resize-y";
// "Datei wählen …": a button around the hidden file input.
export const IMPORT_FILE = "self-start inline-flex flex-row items-center gap-1.5 cursor-pointer";
// Columns (or Anki's fields) to properties: a grid of labelled selects.
export const IMPORT_MAPPING = "display-grid grid-cols-[repeat(auto-fill,minmax(13.125rem,1fr))] gap-x-3.5 gap-y-2.5";
export const IMPORT_MAPPING_LABEL = "display-grid gap-1 min-w-0";
// A column's name with its first value below it.
export const IMPORT_COLUMN = "display-grid font-semibold min-w-0";
export const IMPORT_SAMPLE = "font-normal text-secondary-text truncate";
// Lines not imported, or the package's warnings: a box with a heading line and a list.
export const IMPORT_ERRORS = "study-import-errors border border-study-warn-line rounded-[0.5rem] px-3 py-2 text-md";
export const IMPORT_ERRORS_LINE = "m-0 flex gap-1.5 items-center";
export const IMPORT_ERRORS_LIST = "mt-1.5 mx-0 mb-0 pl-5";
