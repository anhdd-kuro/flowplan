// A meeting's call or waiting room changed (#953): the workspace's live
// signal carries "meeting:<id>" in its calls part, to those who may see
// the meeting (modules/scheduling/call-context.ts registers the readers). The
// meeting screen asks for the meeting again.
import { callsChanged } from "@/modules/app-shell/workspace-live";

export function meetingsChanged(m: { id: string }) {
  callsChanged([`meeting:${m.id}`]);
}
