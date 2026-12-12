// The limits and words of the in-call features (calls package) that the
// call screen shares with the server – pure, no database (modules/calls/ui/
// call-features.tsx, modules/calls/polls.ts, modules/calls/page-share.ts).
export { PAGE_SHARE_ROLES, type PageShareRole } from "@/modules/document-model/call-view";
export const POLL_QUESTION_MAX = 200;
export const POLL_OPTION_MAX = 100;
export const POLL_OPTIONS_MAX = 10;
