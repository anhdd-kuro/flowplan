// A call's stored row and who a moderator made co-moderators of it.
// Moved out of modules/calls/store.ts so a leaf (the call history, the
// in-call features) can read them without importing the whole call store.
import { one } from "@/modules/platform/db";
import type { CallRow } from "@/modules/calls/call-row-types";

// Who a moderator made co-moderators of this call (modules/calls/roles.ts).
export function coModeratorsOf(row: Pick<CallRow, "co_moderators">): string[] {
  try {
    const list = JSON.parse(row.co_moderators || "[]") as unknown;
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}
// Raw: the whole row (SELECT *) – the call view, the hooks and other modules read it (columns of later migrations included).
export const callRow = async (callId: string) => await one<CallRow>("SELECT * FROM calls WHERE id=?", callId);
