import type { CallContext } from "@/modules/document-model/call-view";

export type CallRow = {
  id: string;
  workspace_id: string;
  context_kind: CallContext["kind"];
  context_id: string;
  started_by: string | null;
  started_at: number;
  webinar: number;
  breakout: string | null;
  removed: string | null;
  // What a moderator spotlit for everyone (modules/calls/spotlight.ts; absent
  // on an older database until its migration ran).
  spotlight?: string | null;
  // Schema 190 (modules/calls/roles.ts, modules/calls/captions.ts).
  co_moderators?: string | null;
  captions?: string | null;
  // Schema 191 (modules/calls/route.ts): "livekit", "mesh" or "plan", decided
  // when the call starts (NULL: started before – the instance's setup).
  media_route?: string | null;
};
