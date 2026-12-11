// The five states of a task in a document: the code is in modules/shared/task-status.ts
// (pure; the encrypted documents' Markdown in modules/auth/e2ee-markdown.ts writes
// the same task symbols). Re-exported for the importers of this file.
export * from "@/modules/shared/task-status";
