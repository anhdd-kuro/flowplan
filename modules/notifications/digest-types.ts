export type WeeklyDigest = {
  changed: { pageId: string; title: string; workspaceId: string; workspace: string; editors: string[]; at: number }[];
  open: { text: string; due: string | null; pageId: string; title: string }[];
  overdue: { text: string; due: string | null; pageId: string; title: string }[];
};
