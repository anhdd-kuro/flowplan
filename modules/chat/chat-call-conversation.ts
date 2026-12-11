// What the calls of a conversation ask of the chat (modules/calls/call-context-registry.ts
// CallConversation): which conversations the person may read (the call log)
// and a message as the person (a poll's result). Registered when this
// loads, through modules/chat/chat-registrations.ts.
import { registerCallConversation } from "@/modules/calls/call-context-registry";
import { readableChats } from "./chat-access";
import { sendMessage } from "./chat-messages";

registerCallConversation({
  readable: readableChats,
  async post(user, channelId, text) {
    await sendMessage(user, { channelId, text });
  },
});
