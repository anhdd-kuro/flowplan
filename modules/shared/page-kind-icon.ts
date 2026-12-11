// The icon a new page starts with when none is chosen: by its kind. The
// server's createPage (modules/workspaces/seed.ts) and a page made offline
// (modules/offline/offline-create.ts, sent with its create) use it alike.
export const pageKindIcon = (kind: string) =>
  kind === "whiteboard" ? "whiteboard" : kind === "journal" ? "journal" : kind === "dashboard" ? "dashboard" : kind === "notebook" ? "notebook" : kind === "workflow" ? "workflow" : "file";
