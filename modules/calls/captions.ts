// Live captions in a call (calls package) – through the own server's
// Whisper only, never an external service: the instance's speech
// recognition for calls (modules/calls/transcription.ts) must resolve to
// "local" (CALLS_WHISPER_URL, or the instance's WHISPER_URL without a key).
//
//   Switching   anyone in the call switches them on (guests too) or off;
//               everyone sees "Untertitel an" while they are. Each person
//               can hide them on their own screen (the browser keeps that).
//   Pipeline    while they are on, each speaker's browser sends short
//               chunks of its own microphone (a few seconds, only when
//               something was said) to the own server
//               (POST /api/calls/caption); the text goes to everyone in
//               the call (in their breakout room) with the speaker's name
//               as a "caption" event. Nothing is stored – neither the
//               audio nor the text; captions are gone with the call.
//   Not here    in end-to-end encrypted spaces (the server would hear what
//               it must not), where the workspace has the AI switched off,
//               where live transcription is switched off
//               (MEETING_LIVE_TRANSCRIPTION=off) – and without a local
//               Whisper.
//   Limits      the speaker's transcription minutes (modules/transcription/transcription-
//               quota.ts; a guest's count against who switched the
//               captions on), their right to live transcription, and a
//               rate per speaker and per call.
import { z } from "zod";
import { HttpError } from "@/modules/platform/http-error";
import { and, eq } from "drizzle-orm";
import { one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { callMembersTable } from "@/modules/platform/db-schema/call-members";
import { callsTable } from "@/modules/platform/db-schema/calls";
import { chatChannelsTable } from "@/modules/platform/db-schema/chat-channels";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { schedMeetingsTable } from "@/modules/platform/db-schema/sched-meetings";
import { usersTable } from "@/modules/platform/db-schema/users";
import type { Identity } from "@/modules/shared/types";
import { allow } from "@/modules/platform/action-limits";
import { deliver } from "./hub";
import { callTranscriber } from "./transcription";
import { announce, contextOf, participant, type CallRow } from "./store";

export type CaptionsState = { by: string; at: number };
export const CAPTION_MAX_BYTES = 24 * 1024;
export const CAPTION_TEXT_MAX = 500;
// At most this many chunks per speaker and per call in a minute.
export const CAPTION_RATE_SPEAKER = 30;
export const CAPTION_RATE_CALL = 240;
export const CAPTION_TEXTS = {
  unavailable: "Untertitel gibt es hier nicht: Sie brauchen die eigene Spracherkennung des Servers, eingeschaltete KI und keinen verschlüsselten Bereich.",
  off: "Die Untertitel sind aus.",
  notAllowed: "Live-Transkription ist für dich nicht freigeschaltet.",
  tooMany: "Zu viele Untertitel in kurzer Zeit.",
  tooLarge: "Dieser Abschnitt ist zu lang.",
} as const;

type Stored = { by: string; byId: string | null; at: number };
function stored(row: Pick<CallRow, "captions">): Stored | null {
  if (!row.captions) return null;
  try {
    const c = JSON.parse(row.captions) as Partial<Stored>;
    return typeof c.by === "string" && typeof c.at === "number" ? { by: c.by, byId: typeof c.byId === "string" ? c.byId : null, at: c.at } : null;
  } catch {
    return null;
  }
}
export const captionsOf = (row: Pick<CallRow, "captions">): CaptionsState | null => {
  const s = stored(row);
  return s ? { by: s.by, at: s.at } : null;
};

// The local Whisper for captions, or null (an external service never).
export async function localCaptioner() {
  const { instanceSettings } = await import("@/modules/instance/instance-settings");
  const transcriber = callTranscriber((await instanceSettings()).callTranscription);
  return transcriber?.kind === "local" ? transcriber : null;
}
// A page's space (read as the Page field isEncryptedPage takes).
const pageSpace = async (id: string) => (await orm.select({ space_id: pagesTable.space_id }).from(pagesTable).where(eq(pagesTable.id, id)).limit(1))[0] as { space_id: string } | undefined;
// Whether the context is in an end-to-end encrypted space.
async function encryptedContext(row: CallRow) {
  const { isEncryptedPage, encryptedSpace } = await import("@/modules/auth/e2ee-server");
  const context = contextOf(row);
  if (context.kind === "page") return await isEncryptedPage(await pageSpace(context.id));
  if (context.kind === "channel" || context.kind === "direct") {
    const [channel] = await orm.select({ space_id: chatChannelsTable.space_id }).from(chatChannelsTable).where(eq(chatChannelsTable.id, context.id)).limit(1);
    return !!(await encryptedSpace(channel?.space_id));
  }
  if (context.kind === "meeting") {
    const [m] = await orm.select({ space_id: schedMeetingsTable.space_id, page_id: schedMeetingsTable.page_id }).from(schedMeetingsTable).where(eq(schedMeetingsTable.id, context.id)).limit(1);
    if (await encryptedSpace(m?.space_id)) return true;
    return m?.page_id ? await isEncryptedPage(await pageSpace(m.page_id)) : false;
  }
  return true;
}
// Whether captions are possible in this call at all.
export async function captionsAvailable(row: CallRow) {
  const { liveEnabled } = await import("@/modules/transcription/transcription-quota");
  const { moduleOffIn } = await import("@/modules/feature-modules/workspace-modules");
  if (!liveEnabled() || !(await localCaptioner())) return false;
  if (await moduleOffIn("ai", row.workspace_id)) return false;
  return !(await encryptedContext(row));
}

// On or off for everyone (anyone in the call; `who`: an account or a guest).
export async function switchCaptions(row: CallRow, who: { id: string | null; name: string }, on: boolean, now = Date.now()) {
  if (on && !(await captionsAvailable(row))) throw new HttpError(409, CAPTION_TEXTS.unavailable);
  if (on === !!stored(row)) return { ok: true };
  await orm
    .update(callsTable)
    .set({ captions: on ? JSON.stringify({ by: who.name.slice(0, 200), byId: who.id, at: now }) : null })
    .where(eq(callsTable.id, row.id));
  // Raw: the whole row (SELECT *) goes to announce() and the call view.
  const fresh = await one<CallRow>("SELECT * FROM calls WHERE id=?", row.id);
  if (fresh) await announce(fresh);
  return { ok: true };
}
export async function setCaptions(user: Identity, callId: string, clientId: string, on: boolean) {
  const { row } = await participant(user, callId, clientId);
  return await switchCaptions(row, { id: user.id, name: user.name }, on);
}

export const captionInput = z.object({
  audio: z.string().min(1).max(Math.ceil((CAPTION_MAX_BYTES * 4) / 3) + 8),
  mime: z.string().regex(/^audio\/(webm|ogg|mp4)(;\s*codecs=[\w.]+)?$/).default("audio/webm"),
});
// One chunk of a speaker's microphone: its text to everyone in the call
// (in the speaker's room). `speaker.id`: the account or guest id the others
// know them by; `quota`: whose minutes it counts against.
export async function captionChunk(row: CallRow, speaker: { id: string; name: string; room: number }, quota: { id: string; isAdmin?: boolean } | null, body: unknown, now = Date.now()) {
  const b = captionInput.parse(body);
  const state = stored(row);
  if (!state) throw new HttpError(409, CAPTION_TEXTS.off);
  const whisper = await localCaptioner();
  if (!whisper || !(await captionsAvailable(row))) throw new HttpError(409, CAPTION_TEXTS.unavailable);
  if (quota) {
    const { transcriptionLimits } = await import("@/modules/transcription/transcription-quota");
    if (!(await transcriptionLimits({ id: quota.id, isAdmin: !!quota.isAdmin })).live) throw new HttpError(403, CAPTION_TEXTS.notAllowed);
  }
  const bytes = Buffer.from(b.audio, "base64");
  if (!bytes.length) throw new HttpError(400, "Ungültige Eingabe.");
  if (bytes.length > CAPTION_MAX_BYTES) throw new HttpError(413, CAPTION_TEXTS.tooLarge);
  if (!allow(`caption:${row.id}:${speaker.id}`, CAPTION_RATE_SPEAKER, 60_000, now) || !allow(`caption-call:${row.id}`, CAPTION_RATE_CALL, 60_000, now))
    throw new HttpError(429, CAPTION_TEXTS.tooMany);
  const { transcribe } = await import("@/modules/transcription/transcribe");
  const mime = b.mime.split(";")[0];
  const result = await transcribe(new Blob([new Uint8Array(bytes)], { type: mime }), `caption.${mime.split("/")[1]}`, {
    endpoint: { url: whisper.url, model: whisper.model },
    ...(quota ? { user: { id: quota.id, isAdmin: !!quota.isAdmin }, checkLength: false } : {}),
  });
  const text = result.text.replace(/\s+/g, " ").trim().slice(0, CAPTION_TEXT_MAX);
  if (!text) return { ok: true, text: "" };
  const payload = { type: "caption", from: speaker.id, name: speaker.name.slice(0, 200), text, at: now };
  // Breakout rooms: only the speaker's room hears it (guests sit in the main room).
  if (row.breakout) {
    for (const m of await orm.select({ user_id: callMembersTable.user_id }).from(callMembersTable).where(and(eq(callMembersTable.call_id, row.id), eq(callMembersTable.room, speaker.room)))) deliver({ callId: row.id, to: m.user_id, payload });
    if (speaker.room === 0) {
      const { extraParticipants } = await import("./extras");
      for (const g of await extraParticipants(row.id)) deliver({ callId: row.id, to: g.id, payload });
    }
  } else deliver({ callId: row.id, payload });
  return { ok: true, text };
}
export async function memberCaption(user: Identity, callId: string, clientId: string, body: unknown) {
  const { row, member, device } = await participant(user, callId, clientId);
  // Who speaks: their main device (an added one is muted by design).
  if (device || !member.speaker) throw new HttpError(403, CAPTION_TEXTS.notAllowed);
  return await captionChunk(row, { id: user.id, name: user.name, room: Number(member.room) || 0 }, { id: user.id, isAdmin: !!user.isAdmin }, body);
}
// A guest's chunk counts against who switched the captions on (a guest
// did: who started the call).
export async function guestCaption(row: CallRow, guest: { id: string; name: string }, body: unknown) {
  const byId = stored(row)?.byId ?? row.started_by;
  const quota = byId ? (await orm.select({ id: usersTable.id }).from(usersTable).where(and(eq(usersTable.id, byId), eq(usersTable.disabled, 0))).limit(1))[0] : undefined;
  if (!quota) throw new HttpError(409, CAPTION_TEXTS.off);
  return await captionChunk(row, { id: guest.id, name: guest.name, room: 0 }, { id: quota.id, isAdmin: false }, body);
}
