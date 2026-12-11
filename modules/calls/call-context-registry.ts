// The kinds of a call's context and the resolvers that say who may take
// part in one: the registry the contexts' own modules register into
// (the meeting's call, modules/calls/call-context.ts; a conversation's
// calls, modules/chat/chat-calls.ts). Moved out of
// modules/calls/rights.ts so they can register without importing the
// whole rights module. The resolvers live on globalThis, shared by
// every copy of this module (as before).
import type { Identity } from "@/modules/shared/types";

export type CallRight = "speak" | "listen";
// "meeting": a scheduled meeting's call (#953, modules/calls/call-context.ts).
export type CallContextKind = "page" | "channel" | "direct" | "meeting";
export const CALL_CONTEXT_KINDS: readonly CallContextKind[] = ["page", "channel", "direct", "meeting"];
export type CallContext = { kind: CallContextKind; id: string };
// What a context says about one person: their right and where it lives.
// `moderate`: they moderate its calls (#954, modules/calls/media-rules.ts) – on
// a page its owners and editors; a context of its own (a meeting, #953)
// names its organisers. Who started a call moderates it anyway.
// `start`: false – they may join a running call but not start one (a
// channel's call rule, modules/chat/chat-rules.ts); missing: who speaks starts.
export type ContextAccess = { right: CallRight; workspaceId: string; title: string; moderate?: boolean; start?: boolean };

type Resolver = (user: Identity, id: string) => Promise<ContextAccess>;
const runtime = globalThis as { flowplanCallContexts?: Map<CallContextKind, Resolver> };
export const resolvers = (runtime.flowplanCallContexts ??= new Map());

// A context kind of its own (the chat's channels and direct messages): the
// resolver throws an HttpError when the person may not take part.
export function registerCallContext(kind: CallContextKind, resolver: Resolver) {
  resolvers.set(kind, resolver);
}
