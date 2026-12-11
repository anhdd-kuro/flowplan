"use client";
// The chat of a conversation's call (#951 with #952): a call of a channel or
// a direct conversation writes into that conversation – what is said there
// stays with it, for everyone who may read it, like any message. A page's
// call keeps its own chat, in this tab only (modules/calls/ui/call-panel.tsx, which shows this through the shell's slot, modules/app-shell/ui/host-registration.ts).
// In an end-to-end encrypted space, and while the chat is switched off,
// the call's chat stays the ephemeral one (call-panel.tsx CallChat decides).
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { PaperPlaneRight } from "@phosphor-icons/react";
import type { ChannelSummary } from "@/modules/chat/chat";
import type { ChatMessage } from "@/modules/chat/chat-client";
import { useT } from "@/modules/i18n/ui/i18n";
import { CHAT, CHAT_FIELD, CHAT_FORM, CHAT_LINE, CHAT_LIST, CHAT_TEXT, chatName, hint } from "@/modules/calls/ui/call-parts";
import { api, reportError } from "@/modules/ui/ui/ui";
import { CHAT_CHANGED_EVENT } from "@/modules/ui/ui/use-workspace-signals";
import { ChatText, NO_REFS, type ChatRefs } from "./chat-text";

const SHOWN = 40;
const NO_PEOPLE: ReadonlyMap<string, string> = new Map();
const NO_PAGES: ReadonlyMap<string, { title: string }> = new Map();
type Page = { channel: ChannelSummary; messages: ChatMessage[]; refs: ChatRefs };

export function ConversationCallChat({ channelId, self, mayWrite }: { channelId: string; self: { id: string; name: string }; mayWrite: boolean }) {
  const t = useT();
  const [page, setPage] = useState<Page | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement | null>(null);
  const load = useCallback(async () => {
    try {
      setPage(await api<Page>(`/api/chat/messages?channel=${encodeURIComponent(channelId)}&limit=${SHOWN}`));
    } catch {
      // The next signal tries again.
    }
  }, [channelId]);
  useEffect(() => {
    void load();
    const changed = (e: Event) => {
      const ids = (e as CustomEvent<string[] | null>).detail;
      if (!ids || ids.includes(channelId)) void load();
    };
    window.addEventListener(CHAT_CHANGED_EVENT, changed);
    return () => window.removeEventListener(CHAT_CHANGED_EVENT, changed);
  }, [channelId, load]);
  const shown = (page?.messages ?? []).filter((m) => !m.deleted && (m.text || m.attachments.length));
  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [shown.length]);
  const submit = async () => {
    const line = text.trim();
    if (!line || busy) return;
    setBusy(true);
    try {
      await api("/api/command", { action: "chat.send", channelId, messageId: crypto.randomUUID(), text: line });
      setText("");
      await load();
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };
  return (
    <section className={CHAT} aria-label={t("Chat im Anruf", "Chat in the call")}>
      <p className={hint("subtle")}>{t("Geht in die Unterhaltung – alle, die sie lesen dürfen, sehen es.", "Goes into the conversation – everyone who may read it sees it.")}</p>
      <ol ref={list} className={CHAT_LIST}>
        {shown.map((m) => (
          <li key={m.id} className={CHAT_LINE}>
            <span className={chatName(m.author?.id === self.id)}>{m.author?.id === self.id ? t("Du", "You") : (m.author?.name ?? t("Gelöschtes Konto", "Deleted account"))}</span>
            <span className={CHAT_TEXT}>
              {m.text ? <ChatText text={m.text} refs={page?.refs ?? NO_REFS} me={self.id} people={NO_PEOPLE} pages={NO_PAGES} /> : t(`${m.attachments.length} Datei(en)`, `${m.attachments.length} file(s)`)}
            </span>
          </li>
        ))}
      </ol>
      {mayWrite && page?.channel.mayPost ? (
        <form
          className={CHAT_FORM}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <textarea className={CHAT_FIELD} value={text} rows={1} maxLength={8000} placeholder={t("Nachricht an die Unterhaltung", "Message to the conversation")} aria-label={t("Nachricht an die Unterhaltung", "Message to the conversation")} onChange={(e) => setText(e.target.value)} onKeyDown={key} />
          <button type="submit" className="icon-button" aria-label={t("Senden", "Send")} title={t("Senden", "Send")} disabled={!text.trim() || busy}>
            <PaperPlaneRight size={18} />
          </button>
        </form>
      ) : (
        <p className={hint("subtle")}>{t("Du kannst hier nur lesen.", "You can only read here.")}</p>
      )}
    </section>
  );
}
