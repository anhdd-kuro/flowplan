// A spotlight for everyone (calls package, B1): a moderator puts one tile –
// a person, or a shared screen as "screen:<peer>" (modules/calls/layout.ts) –
// large on everyone's call screen, guests' too. It is part of the call's
// state (calls.spotlight, modules/calls/store.ts CallView.spotlight), so who
// joins later sees it as well; it goes when a moderator ends it, and the
// call screens ignore it while what it names is not in the call (any more).
// Each person can still pin something else for themselves.
import { HttpError } from "@/modules/platform/http-error";
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { callsTable } from "@/modules/platform/db-schema/calls";
import type { Identity } from "@/modules/shared/types";
import { TILE_KEY } from "./layout";
import { announce, callRow, participant } from "./store";

export const SPOTLIGHT_TEXTS = {
  moderators: "Das kann, wer diesen Anruf moderiert.",
  invalid: "Ungültige Eingabe.",
} as const;

export async function setSpotlight(user: Identity, callId: string, clientId: string, key: string | null) {
  if (key !== null && !TILE_KEY.test(key)) throw new HttpError(400, SPOTLIGHT_TEXTS.invalid);
  const { member, right } = await participant(user, callId, clientId);
  if (!member.moderator || right !== "speak") throw new HttpError(403, SPOTLIGHT_TEXTS.moderators);
  await orm.update(callsTable).set({ spotlight: key }).where(eq(callsTable.id, callId));
  const row = await callRow(callId);
  if (row) await announce(row);
  return { ok: true, spotlight: key };
}
