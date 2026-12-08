// The limits and words of the in-call features (calls package) that the
// call screen shares with the server – pure, no database (modules/calls/ui/
// call-features.tsx, modules/calls/polls.ts, modules/calls/page-share.ts).
export const POLL_QUESTION_MAX = 200;
export const POLL_OPTION_MAX = 100;
export const POLL_OPTIONS_MAX = 10;
export const PAGE_SHARE_ROLES = ["viewer", "commenter", "editor"] as const;
export type PageShareRole = (typeof PAGE_SHARE_ROLES)[number];
