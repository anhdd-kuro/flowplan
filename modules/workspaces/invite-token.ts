// The token of an invitation (?invite=…). Cut verbatim out of
// modules/auth/auth.ts so the sharing of a page (page-share.ts) need not
// import all of auth.ts; auth.ts re-exports it for its other callers.
import { randomBytes } from "node:crypto";

export const inviteToken = () => randomBytes(24).toString("base64url");
