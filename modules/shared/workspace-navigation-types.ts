// Whether "Seitenleiste" docks beside the view: timelines do unless the
// view says "darüber", tables, boards and lists when the view says
// "daneben" (checklists too, #1050); other views keep the panel over them.
export type SidePanelPlace = "beside" | "over";

// A workspace as a library (#564, e.g. an office handbook): Settings →
// Arbeitsbereich → Allgemein → Bibliothek, owners only. Two things, kept
// in workspaces.navigation (JSON, NULL: neither; modules/platform/db.ts schema 140):
//
//   library  every space of the workspace shows as a library (shelves of
//            books, modules/document-model/library.ts) – spaces created later as well. The
//            spaces' own "Als Bibliothek anzeigen" stays as it is: off
//            again, each space shows as it did before.
//   hidden   places of the sidebar the workspace does without (My tasks,
//            journal, study, graph) – for every member, like the personal
//            feature switches (modules/instance/feature-modules.ts): the sidebar entry,
//            the quick search's commands, the shortcut and the start
//            page's widgets go, nothing is deleted and links still open.
//
// Plain data and pure functions: the browser and the server
// (modules/workspaces/workspace-navigation-server.ts) read it alike.
export const WORKSPACE_PLACES = ["tasks", "journal", "study", "graph"] as const;

export type WorkspacePlace = (typeof WORKSPACE_PLACES)[number];

export type WorkspaceNavigation = { library: boolean; hidden: WorkspacePlace[] };
