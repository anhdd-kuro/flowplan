"use client";
// Small on purpose: the sidebar (modules/chat/ui/chat-nav.tsx) loads it.
import { reportError } from "@/modules/ui/ui/ui";
import { activeCall, callKey, joinCall, showCall } from "@/modules/calls/ui/call-store";

// A voice room ("Sprachraum", schema 187, modules/chat/chat-rules.ts): its call is
// always open – one click joins (starting it when nobody is in it), no
// announcement, nobody rung. Used by the sidebar and the conversation.
export async function enterVoiceRoom(channelId: string, me: { id: string; name: string }) {
  const key = callKey({ kind: "channel", id: channelId });
  if (activeCall()?.key === key) return showCall(true);
  try {
    await joinCall({ kind: "channel", id: channelId }, me);
  } catch (e) {
    reportError(e);
  }
}

