// Failed-attempt rows and the attempts reserved against them, on their
// own: checking a share-link password (modules/publishing/share-access.ts)
// counts its failures in the same table as sign-in attempts, without
// loading the whole local sign-in (modules/auth/local-auth.ts, which
// imports these back and re-exports reserveAttempt, pruneLoginFailures
// and failuresSince). Failed sign-in attempts counted in the database
// (login_failures): how many one key had since a moment, and since a
// window, so the journal PIN (modules/journal/journal-extras.ts) counts
// its attempts without loading the sign-in machinery.
import { and, count as countRows, eq, gte, inArray, lt, notLike, or, sql } from "drizzle-orm";
import { id, inTransaction } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { loginFailuresTable } from "@/modules/platform/db-schema/login-failures";

const lf = loginFailuresTable;
export const failuresOf = async (key: string, since: number) =>
  Number((await orm.select({ n: countRows() }).from(lf).where(and(eq(lf.key, key), gte(lf.at, since))))[0]?.n || 0);

// Failures within `windowMs` under `key` (for limits with their own windows).
export async function failuresSince(key: string, windowMs: number, now = Date.now()) {
  return await failuresOf(key, now - windowMs);
}
// The key itself, or one starting with `prefix` (compared as text, see clearFailures).
export const keyOrPrefix = (key: string, prefix: string) => or(eq(lf.key, key), sql`substr(${lf.key}, 1, ${[...prefix].length}) = ${prefix}`);

// ---- Attempts: reserved before the secret is checked ----
//
// Checking the count, then the secret, then writing the failure leaves a
// gap: on PostgreSQL parallel requests all read the same count before any
// of them writes, and each gets its guess (300 wrong codes at once, none
// refused). So an attempt first writes its row – under "<key>#<nonce>", so
// it can be told apart – and then counts, its own row and every attempt
// still running included; over the limit, it takes the row back and is
// refused. Of the parallel attempts, the one written last sees all the
// others, so no more than the limit get through. A wrong secret turns the
// row into an ordinary failure under <key>; anything else (right secret,
// another error) takes it away again. Rows are written on their own, never
// inside a transaction, so they count for everybody at once; a process that
// dies in between leaves a row that counts as a failure until it is pruned.
// SQLite behaves as before: the same limits, the same rows afterwards.
export type AttemptCounter = { key: string; limit: number; windowMs: number };
export type Attempt = {
  // The secret was wrong: the attempt counts as a failure.
  failed(): Promise<void>;
  // Done (in a finally): without failed(), the attempt leaves no trace.
  end(): Promise<void>;
};
const RESERVED = "#";
// Failures and running attempts under a key since `since`.
async function attemptsSince(key: string, since: number) {
  const prefix = `${key}${RESERVED}`;
  return Number((await orm.select({ n: countRows() }).from(lf).where(and(keyOrPrefix(key, prefix), gte(lf.at, since))))[0]?.n || 0);
}
// Reserves one attempt under every counter's key; null when one of them
// already had `limit` failures (or running attempts) within its window.
export async function reserveAttempt(list: AttemptCounter[], now = Date.now()): Promise<Attempt | null> {
  if (inTransaction()) throw new Error("reserveAttempt runs outside transactions: its rows must count for parallel requests at once.");
  const nonce = id();
  const reserved = new Map([...new Set(list.map((c) => c.key))].map((key) => [key, `${key}${RESERVED}${nonce}`]));
  for (const row of reserved.values()) await orm.insert(lf).values({ key: row, at: now });
  let open = true;
  const end = async () => {
    if (!open) return;
    open = false;
    await orm.delete(lf).where(inArray(lf.key, [...reserved.values()]));
  };
  for (const { key, limit, windowMs } of list)
    if ((await attemptsSince(key, now - windowMs)) > limit) {
      await end();
      return null;
    }
  return {
    async failed() {
      if (!open) return;
      open = false;
      for (const [key, row] of reserved) await orm.update(lf).set({ key }).where(eq(lf.key, row));
    },
    end,
  };
}

// Old failures go – but journal PIN counters (pin:…, modules/journal/journal-extras.ts)
// count over a whole day, so they keep a day.
export async function pruneLoginFailures(before: number, now = Date.now()) {
  await orm.delete(lf).where(or(and(notLike(lf.key, "pin:%"), lt(lf.at, before)), lt(lf.at, now - 24 * 60 * 60 * 1000)));
}
