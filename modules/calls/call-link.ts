// Whether a call guest link counts: the switches on and the link still
// there. Moved out of modules/calls/call-guest-link.ts so the meeting
// guests (modules/calls/guests.ts) can resolve a call link's host without
// importing the call guest link machinery.
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { moduleOffIn } from "@/modules/feature-modules/workspace-modules";
import { callGuestLinksTable } from "./db-schema/call-guest-links";

export const callGuestsOn = async (workspaceId: string) => !(await moduleOffIn("calls", workspaceId)) && !(await moduleOffIn("guestlinks", workspaceId));

// A link that still counts: not revoked, its call still there (the row
// goes with the call), and the switches on.
export async function callLinkOf(linkId: string) {
  const [link] = await orm.select().from(callGuestLinksTable).where(eq(callGuestLinksTable.id, linkId)).limit(1);
  if (!link || !(await callGuestsOn(link.workspace_id))) return null;
  return link;
}
