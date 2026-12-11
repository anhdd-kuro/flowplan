// The snapshot lives in modules/platform/db-restore.ts (the restore loads
// what the snapshot writes); this file re-exports it for its importers.
export { snapshotDatabase } from "./db-restore";
