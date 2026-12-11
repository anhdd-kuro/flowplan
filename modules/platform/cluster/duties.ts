// Singleton duties that start at the opening of the database rather than on
// a timer: in cluster mode they wait until this instance leads
// (modules/platform/cluster/leader.ts). Outside cluster mode they run at once, as before.
// The staged restore's deferral now lives with the opening steps that call
// it (cut out of this file into modules/platform/db.ts, which re-exports
// it here for the existing callers).
export { deferRestoreToLeader } from "../db";
