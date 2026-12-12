// What browser and server share of the links to issues, pull requests and
// merge requests (#654): the providers of the issue sync and the Git
// connection (modules/issues) and an issue preview
// (modules/issues/issue-preview.ts fetches it, the hover card and the state
// icon of modules/editor-kit/ui/issue-links-store.tsx show it).
import type { IssueLinkKind } from "@/modules/shared/issue-link-kind";

// Forgejo and Gitea share one API and are one provider ("forgejo").
export const ISSUE_PROVIDERS = ["github", "gitlab", "forgejo"] as const;
export type IssueProvider = (typeof ISSUE_PROVIDERS)[number];
export type IssueState = "open" | "closed" | "merged" | "draft";
export type IssueLabel = { name: string; color: string };
export type IssuePreview = {
  url: string;
  provider: IssueProvider;
  host: string;
  repo: string;
  number: number;
  kind: IssueLinkKind;
  state: IssueState;
  title: string;
  author: string;
  createdAt: string;
  excerpt: string;
  labels: IssueLabel[];
};
// unsupported: no issue link of an allowed host; private: not readable
// without a token (no connection to that server); not_found: not there,
// or the token may not read it; rate_limited: the provider or the per-person
// limit; unavailable: the provider did not answer.
type IssuePreviewError = "unsupported" | "private" | "not_found" | "rate_limited" | "unavailable";
export type IssuePreviewResult = IssuePreview | { url: string; error: IssuePreviewError };
// Links asked about in one request (POST /api/issue-sync/preview).
export const MAX_PREVIEW_URLS = 20;
