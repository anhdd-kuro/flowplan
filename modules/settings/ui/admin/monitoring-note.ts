// The note keeps its 13px type size even on phones, where text-md grows.
const layout = "flex flex-wrap gap-1.5 rounded-md px-3.5 py-2.5 text-[0.8125rem]";
const info = "bg-blue-light";
const warning = "bg-move-banner text-instance-warn-text dark:bg-move-banner-dark dark:text-push-problem-dark";
const standard = `${layout} mx-0 mt-0 mb-3.5`;
export const monitoringNote = `${standard} items-center ${info}`;
export const monitoringWarning = `${standard} items-center ${warning}`;
export const commsNote = `${layout} mx-0 mt-2.5 mb-0 items-center ${info}`;
export const verdictNote = `${layout} mx-0 mt-1.5 mb-0 items-center bg-verdict-note text-foreground dark:bg-verdict-note-dark`;

const withActions = `${standard} items-start [&>svg]:mt-0.5 [&>svg]:flex-none`;
export const litestreamStatus = `${withActions} ${info}`;
export const litestreamAlert = `${withActions} ${warning}`;
export const noteText = "min-w-0 flex-[1_1_0]";
// The global chrome selector uses the -actions class for selection, cursor and touch callout.
export const noteActions = "mon-note-actions flex flex-[1_0_100%] flex-wrap gap-2 pl-5.5";
