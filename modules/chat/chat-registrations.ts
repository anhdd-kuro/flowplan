// What the chat registers with the features below it, which must not import
// it (docs/architecture/modules.md, layers): a conversation as the context of
// a call (modules/chat/chat-calls.ts), what calls ask of the chat
// (chat-call-conversation.ts) and where a conversation's recording goes
// (chat-recording.ts). Nothing imports this file but the entries that load
// modules/api/data-steps.ts, which every entry point does before the
// database is opened; calls fail with a named error when it was not loaded
// (modules/calls/call-context-registry.ts, modules/calls/rights.ts).
import "./chat-calls";
import "./chat-call-conversation";
import "./chat-recording";
