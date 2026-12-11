// Moved verbatim to modules/document-model/page-activity.ts (the databases
// module opens a record's page through withActivity and sits below
// documents; notebooks' ink store records page edits); re-exported here so
// other callers and the tests keep working.
export {
  followerCount,
  isFollowing,
  pageReaders,
  recentVisits,
  recordPageEdit,
  setFollowing,
  visitPage,
  withActivity,
  type SinceVisit,
} from "@/modules/document-model/page-activity";
