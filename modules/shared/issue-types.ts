// What browser and server share of the links to issues, pull requests and
// merge requests (#654): the providers of the issue sync
// (modules/issues/issue-sync.ts) and an issue preview
// (modules/issues/issue-preview.ts fetches it, the hover card and the state
// icon of modules/editor-kit/ui/issue-links-store.tsx show it).
import type { IssueLinkKind } from "./issue-link-url";

export type IssueProvider = "github" | "gitlab" | "forgejo";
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
export type IssuePreviewError = "unsupported" | "private" | "not_found" | "rate_limited" | "unavailable";
export type IssuePreviewResult = IssuePreview | { url: string; error: IssuePreviewError };
