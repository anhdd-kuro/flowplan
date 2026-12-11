// A consistent copy of the whole database as a SQLite file: the format of
// instance backups, scheduled backups and instance moves, on either
// database (cut out of this file into modules/platform/db-restore.ts,
// which also loads such a file back, and re-exported here for the
// existing callers).
export { snapshotDatabase } from "./db-restore";
