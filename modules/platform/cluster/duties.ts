// The cluster duties at the database's opening live in modules/platform/db.ts
// (deferRestoreToLeader, with the other opening steps); this file re-exports
// it for the imports that named it here.
export { deferRestoreToLeader } from "../db";
