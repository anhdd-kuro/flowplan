// The name of the session cookie: the sign-in sets it
// (modules/auth/auth.ts, which re-exports it), and the platform's
// idempotency keys (modules/platform/idempotency.ts) read it from a
// request to find whose key it is – without importing the sign-in itself.
export const cookieName = "flowplan_session";
