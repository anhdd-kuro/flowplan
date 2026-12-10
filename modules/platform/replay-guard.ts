// One-time values of signed deliveries from outside (Mailgun's token, Slack's
// event_id): a signature only proves who sent a request, not that it is the
// first time. Each value is remembered for as long as its signature stays
// valid, in the database (route handlers run as separate module instances).
// The fingerprint tells a sender's own retry (the same body) from a replay
// that reuses the value with another body.
import { eq, lte } from "drizzle-orm";
import { orm } from "./orm";
import { replayGuardTable } from "./db-schema/replay-guard";

// "new" the first time; "same" when the value came before with the same
// fingerprint, "other" with another one (within `ttlMs` of the first use).
export async function claimOnce(key: string, fingerprint: string, ttlMs: number, now = Date.now()): Promise<"new" | "same" | "other"> {
  const t = replayGuardTable;
  await orm.delete(t).where(lte(t.expires, now));
  const [seen] = await orm.select({ fingerprint: t.fingerprint }).from(t).where(eq(t.key, key)).limit(1);
  if (seen) return seen.fingerprint === fingerprint ? "same" : "other";
  await orm.insert(t).values({ key, fingerprint, expires: now + ttlMs });
  return "new";
}
