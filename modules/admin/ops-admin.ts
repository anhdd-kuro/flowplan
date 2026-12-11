// The browser-admin check of Administration → Operations
// (modules/admin/admin-ops.ts): cut verbatim out of admin-ops.ts so the
// files that only need the check (comms-stats.ts, litestream-health.ts,
// restarts/history.ts) need not load all of admin-ops; admin-ops.ts
// re-exports it for its remaining callers.
import { HttpError } from "@/modules/platform/http-error";
import { requireAdmin } from "@/modules/workspaces/permissions";
import type { Identity } from "@/modules/shared/types";

// Administrators in the browser only: API tokens never administer, not even
// those of administrators.
export function requireOpsAdmin(user: Identity) {
  if (user.apiScope) throw new HttpError(403, "Mit einem API-Token nicht möglich.");
  requireAdmin(user);
  return user;
}
