import type { ComposerPage } from "@/modules/chat/ui/chat-composer";
import type { MediaPick } from "@/modules/files/ui/media-picker";

export type ChatContext = {
  workspaceId: string;
  me: { id: string; name: string };
  // The workspace's members (guests marked: they have no chat).
  members: readonly { id: string; name: string; email?: string; guest?: number | boolean }[];
  spaces: readonly { id: string; name: string; deleted_at?: string | null; encrypted?: number | boolean | null }[];
  // Spaces this person may create channels in (null: by the workspace role).
  writableSpaces: ReadonlySet<string> | null;
  // The pages this person may read, under the titles they know.
  pages: readonly (ComposerPage & { space_id: string })[];
  onOpenPage: (pageId: string, rowId: string | null) => void;
  navigate: (hash: string) => void;
  upload?: (channelId: string, file: File) => Promise<MediaPick>;
};
