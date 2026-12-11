// Moved verbatim to modules/document-model/record-share-revoke.ts (the
// databases module ends a moved record's shares and sits below publishing);
// re-exported here so the callers that import this file keep working.
export { revokeRecordSharesOfPage, revokeRecordSharesOfRow } from "@/modules/document-model/record-share-revoke";
