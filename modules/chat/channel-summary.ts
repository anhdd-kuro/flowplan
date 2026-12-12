import type { ChannelRules } from "@/modules/chat/chat-rules";
export type NotifyLevel = "all" | "mentions" | "muted";

export type ChannelSummary = {
  id: string;
  kind: "channel" | "direct";
  spaceId: string | null;
  name: string | null;
  general: boolean;
  topic: string | null;
  private: boolean;
  archived: boolean;
  encrypted: boolean;
  members?: { id: string; name: string }[];
  lastSeq: number;
  lastMessageAt: number | null;
  unread: number;
  mentions: number;
  notify: NotifyLevel;
  notifyOwn: boolean;
  mayPost: boolean;
  mayManage: boolean;
  mayDelete: boolean;
  // Schema 171: an encrypted channel's name (decrypted in the browser).
  nameCipher?: string | null;
  // Direct conversations: up to which message the others read (only for a
  // person who shows read receipts, only of people who do).
  receipts?: { userId: string; seq: number }[];
  // Schema 185 (modules/chat/chat-rules.ts): the channel's icon and description,
  // its linked page (only when this person may read it: null otherwise),
  // its rules, and what this person may do by them.
  icon: string | null;
  description: string | null;
  linkedPage: { id: string; title: string | null; icon: string; kind: string } | null;
  rules: ChannelRules;
  // Whether this person is in the conversation (false: left a public channel).
  joined: boolean;
  // Muted until then (a snooze; null: not snoozed).
  mutedUntil: number | null;
  mayPostTop: boolean;
  mayReply: boolean;
  mayAlsoChannel: boolean;
  mayMentionChannel: boolean;
  mayCall: boolean;
  // A channel admin: changes the rules (rules, private, retention, admins).
  mayAdmin: boolean;
  // Schema 187: a voice room (rules.voice) and who is in its call now
  // (the call's people, modules/chat/chat-calls.ts voiceRoomPeople; empty when
  // nobody is). Only for voice rooms.
  voicePeople?: { id: string; name: string }[];
};
