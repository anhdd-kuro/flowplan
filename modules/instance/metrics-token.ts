// Whether a request may read the metrics endpoint. Cut verbatim out of
// modules/admin/instance-ops.ts so the security overview of auth, which
// only asks whether the token is set, need not import all of instance-ops;
// instance-ops re-exports it for its other callers.
import { timingSafeEqual } from "node:crypto";

// The metrics endpoint is off unless FLOWPLAN_METRICS_TOKEN is set; scrapers
// send it as a bearer token.
export function metricsAuthorized(header: string | null) {
  const token = process.env.FLOWPLAN_METRICS_TOKEN || "";
  if (token.length < 16) return null;
  const given = Buffer.from(/^Bearer (.+)$/.exec(header || "")?.[1] || ""),
    expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
