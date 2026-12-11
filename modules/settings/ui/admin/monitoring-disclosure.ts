// Error details and restart history share a native details/summary layout.
export const disclosure = {
  list: "m-0 display-grid list-none grid-cols-1 p-0",
  row: "mon-errgroup min-w-0 border-t border-border first:border-t-0",
  summary: "display-grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-0.5 py-2.25 focus-visible:rounded-[0.375rem] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary focus-visible:outline-offset-2 monitoring-narrow:grid-cols-1 [&::-webkit-details-marker]:hidden",
  main: "display-grid min-w-0 gap-0.5",
  where: "mon-error-where truncate [font:0.75rem/1.4_var(--font-mono)] text-secondary-text",
  what: "mon-error-what truncate text-[0.84375rem] monitoring-narrow:whitespace-normal",
  body: "display-grid min-w-0 grid-cols-1 gap-2 px-0.5 pt-0.5 pb-3.5 [&_.mon-subhead]:m-0 [&_.mon-subhead]:mt-1.5 [&_code]:[font:0.75rem_var(--font-mono)] [&_code]:select-all",
  stack: "mon-error-stack m-0 max-w-full select-text rounded-[0.5rem] border border-solid border-border bg-monitoring-stack px-3 py-2.5 [font:0.75rem/1.55_var(--font-mono)]",
  hint: "muted m-0 text-[0.75rem]",
  actions: "no-select flex flex-wrap gap-2",
};

export const issuePreviewStack = `${disclosure.stack} max-h-65 overflow-auto whitespace-pre-wrap wrap-anywhere`;
