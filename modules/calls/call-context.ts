// The call of a scheduled meeting (#953): the call context "meeting"
// (modules/calls/rights.ts). Its organiser, the members invited (who did not
// decline) and its moderators speak; nobody else of the workspace hears of
// it. Guests come through the guest link (modules/calls/guest-call.ts).
// The feature switches "scheduling" and "calls" both have to be on.
import { HttpError } from "@/modules/platform/http-error";
import { registerCallContext } from "./call-context-registry";
import { registerCallReaders } from "@/modules/workspaces/workspace-live";
import { requireModuleIn } from "@/modules/feature-modules/workspace-modules";
import type { Identity } from "@/modules/shared/types";
import { meetingAccess, meetingRow } from "./meeting-read";

export async function meetingCallAccess(user: Identity, id: string) {
  const m = await meetingRow(id);
  const access = m ? await meetingAccess(user, m) : null;
  if (!m || !access || (!access.moderator && access.attendee?.response === "declined")) throw new HttpError(403, "Keine Berechtigung für dieses Meeting.");
  await requireModuleIn("scheduling", m.workspace_id);
  // Its moderators moderate the call too (#954: mute all, breakout rooms, webinar).
  return { right: "speak" as const, workspaceId: m.workspace_id, title: m.title, moderate: access.moderator };
}
registerCallContext("meeting", meetingCallAccess);
registerCallReaders("meeting", async (user, ids) => {
  const out: string[] = [];
  for (const id of ids.slice(0, 100)) {
    const m = await meetingRow(id);
    if (m && (await meetingAccess(user, m))) out.push(id);
  }
  return out;
});
