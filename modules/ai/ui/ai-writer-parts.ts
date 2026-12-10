// Classes of the writing assistant that other views share (Tailwind unit
// U4+; the rules of app/globals.css they replace are in
// .claude/skills/sync-upstream/rewrites.json).

// A line under an answer naming pages or databases (the pages the answer
// links, modules/ai/links.ts; the databases the AI read, ai-database-notes.tsx).
// `ai-writer-linked`: the hook the specs find it by.
export const WRITER_LINKED =
  "ai-writer-linked m-0 text-sm leading-[1.45] text-muted-foreground [&_svg]:align-[-0.125rem] [&_svg]:text-primary [&_strong]:font-[550] [&_strong]:text-foreground";

// The question box of the writer: the box shows the focus of its borderless
// field (#772), like the fields' own ring (tests/browser/hints-errors-focus.spec.ts).
export const WRITER_ASK =
  "flex items-start gap-2 rounded-md border border-border bg-surface py-1.5 pr-1.5 pl-2.5 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:-outline-offset-1 has-[textarea:focus-visible]:outline-primary";
