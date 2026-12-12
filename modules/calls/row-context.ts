// The context a call row belongs to. Moved out of modules/calls/store.ts
// so a leaf (the captions' state) can name a call's context without
// importing the whole call store.
import type { CallContext } from "./rights";
import type { CallRow } from "@/modules/calls/call-row-types";

export const contextOf = (row: CallRow): CallContext => ({ kind: row.context_kind, id: row.context_id });
