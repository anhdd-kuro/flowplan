// Registers the host screens and their slots with modules/ui/host-slots.ts
// when this file loads (docs/architecture/modules.md, "Hosts and slots").
// Feature files that show a host inside themselves call loadHost(), and the
// hosts take what they need from the shell with slot(), so neither imports
// the other's layer. modules/app-shell/ui/workspace-app.tsx imports this file;
// every entry point that can show a host goes through it.
//
// The hosts stay lazy: only `() => import(…)` here, never a static import of
// a host, so each keeps its own async chunk.
import { lazy } from "react";
import { registerHosts, registerSlots } from "@/modules/ui/host-slots";
import { useSoftKeyboard } from "@/modules/app-shell/ui/mobile-tab-bar";
import { undoFor } from "@/modules/app-shell/undo";

// The docked side panel (#392) loads with its first record.
const SidePanel = lazy(() => import("@/modules/settings-kit/ui/side-panel"));

declare module "@/modules/ui/host-slots" {
  interface Hosts {
    editor: typeof import("@/modules/screens/ui/editor");
    databaseView: typeof import("@/modules/screens/ui/database-view");
  }
  interface Slots {
    SidePanel: typeof SidePanel;
    // The editor's: whether the on-screen keyboard is open (the hook itself).
    useSoftKeyboard: typeof useSoftKeyboard;
    // The inbox sorter's: what takes an applied command back (the shell's undo).
    undoFor: typeof undoFor;
  }
}

registerHosts({
  editor: () => import("@/modules/screens/ui/editor"),
  databaseView: () => import("@/modules/screens/ui/database-view"),
});

registerSlots({ SidePanel, useSoftKeyboard, undoFor });
