// How long a call member who stopped sending keepalives still counts as in the
// call. Cut verbatim out of modules/calls/media-schema.ts, which re-exports it:
// the statistics of calls in admin (modules/admin/comms-stats.ts) count the
// guests seen within it.
export const STALE_MS = 70_000;
