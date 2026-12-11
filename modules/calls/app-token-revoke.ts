// Ending a call's app tokens. Moved out of modules/calls/app-tokens.ts
// so the call store (modules/calls/store.ts) can end them without
// importing the app-token machinery (which needs the call rights).
import { and, eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { callAppTokensTable } from "./db-schema/call-app-tokens";

// The tokens of a call end: all of them (the call ended), a person's
// (removed, lost the rights), or those of one client of theirs (it left).
// Joining from another device leaves the others' tokens alone: whether they
// are still in the call is the call's business (participant), and that
// device may still be in it as well.
export async function revokeCallTokens(callId: string, userId?: string, clientId?: string) {
  if (!userId) await orm.delete(callAppTokensTable).where(eq(callAppTokensTable.call_id, callId));
  else if (clientId)
    await orm
      .delete(callAppTokensTable)
      .where(and(eq(callAppTokensTable.call_id, callId), eq(callAppTokensTable.user_id, userId), eq(callAppTokensTable.client_id, clientId)));
  else await orm.delete(callAppTokensTable).where(and(eq(callAppTokensTable.call_id, callId), eq(callAppTokensTable.user_id, userId)));
}
