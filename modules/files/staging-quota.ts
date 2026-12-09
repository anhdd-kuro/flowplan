// What each person has staged in unfinished uploads (#493–#495): notebook
// recordings (modules/notebooks/notebook-audio.ts), meeting pieces (modules/meetings/meetings.ts) and
// transcription chunks (modules/transcription/transcribe.ts). The bytes wait in modules/files/staging.ts
// (the data folder, or the bucket in cluster mode); staged_uploads keeps one
// row per staged part with its size and whose it is.
//
// Before a part is written, reserveStaged() checks the limits and records
// the part, in one transaction under a lock per person (lockFor: an
// advisory lock on PostgreSQL, the single writer on SQLite), so parallel
// requests and other instances take turns:
// - at most `maxOpen` unfinished uploads of a kind per person (uploads not
//   added to for `staleAfter` no longer count as open; their bytes do);
// - at most `uploadMax` bytes in one upload;
// - the person's staged bytes of every kind together with this part within
//   `room` (what their storage limit and the workspace quota leave).
// The parts go with the staging: releaseStaged() when an upload is
// finished, discarded or swept, sweepStaged() for rows older than the
// staging's own time to live.
import { HttpError } from "@/modules/platform/http-error";
import { and, eq, gt, like, lt, ne, not, sql } from "drizzle-orm";
import { lockFor, transaction } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { stagedUploadsTable } from "./db-schema/staged-uploads";
import type { Identity } from "@/modules/shared/types";

const s = stagedUploadsTable;

export type StagingKind = "notebook-audio" | "meetings" | "transcribe";

export type StagingReservation = {
  kind: StagingKind;
  upload: string;
  part: string;
  // The part's size after this write (a part written again replaces the old size).
  bytes: number;
  maxOpen: number;
  staleAfter: number;
  uploadMax?: number;
  // What this person may still store, null without a limit; asked under the lock.
  room?: () => Promise<number | null>;
  tooLong?: string;
  noRoom?: string;
};

// Records the part, or refuses with 403 (another person's upload), 429 (too
// many open uploads) or 413 (upload too long, no room). Returns whether the
// upload is new (no open part before), for releaseStaged() after a failed write.
export async function reserveStaged(user: Identity, r: StagingReservation): Promise<{ created: boolean }> {
  return await transaction(async () => {
    await lockFor(`staging:${user.id}`);
    const now = Date.now();
    const owner = (await orm
      .select({ user_id: s.user_id })
      .from(s)
      .where(and(eq(s.kind, r.kind), eq(s.upload_id, r.upload), ne(s.user_id, user.id)))
      .limit(1))[0];
    if (owner) throw new HttpError(403, "Keine Berechtigung.");
    const open = await orm
      .select({ upload_id: s.upload_id })
      .from(s)
      .where(and(eq(s.user_id, user.id), eq(s.kind, r.kind), eq(s.active, 1)))
      .groupBy(s.upload_id)
      .having(gt(sql`max(${s.at})`, now - r.staleAfter));
    const created = !open.some((o) => o.upload_id === r.upload);
    if (created && open.length >= r.maxOpen) throw new HttpError(429, "Zu viele Aufnahmen gleichzeitig. Bitte später erneut versuchen.");
    if (r.uploadMax !== undefined) {
      // The sum as the database gives it (null without rows), as the raw read did.
      const [upload] = await orm
        .select({ n: sql<number | null>`sum(${s.bytes})` })
        .from(s)
        .where(and(eq(s.kind, r.kind), eq(s.upload_id, r.upload), ne(s.part, r.part)));
      if (Number(upload?.n || 0) + r.bytes > r.uploadMax) throw new HttpError(413, r.tooLong || "Die Aufnahme ist zu lang.");
    }
    if (r.room) {
      const room = await r.room();
      if (room !== null) {
        const [mine] = await orm
          .select({ n: sql<number | null>`sum(${s.bytes})` })
          .from(s)
          .where(and(eq(s.user_id, user.id), not(and(eq(s.kind, r.kind), eq(s.upload_id, r.upload), eq(s.part, r.part))!)));
        if (Number(mine?.n || 0) + r.bytes > room) throw new HttpError(413, r.noRoom || "Der Speicher reicht für diese Aufnahme nicht.");
      }
    }
    await orm
      .insert(s)
      .values({ kind: r.kind, upload_id: r.upload, part: r.part, user_id: user.id, bytes: r.bytes, active: 1, at: now })
      .onConflictDoUpdate({ target: [s.kind, s.upload_id, s.part], set: { bytes: sql`excluded.bytes`, active: 1, at: sql`excluded.at` } });
    return { created };
  }, user);
}

// Prefixes are digits and "/" (a meeting session: "<n>/"), no wildcards.
const likePrefix = (prefix: string) => {
  if (!/^[0-9/]+$/.test(prefix)) throw new Error("Invalid staging prefix");
  return `${prefix}%`;
};
// The parts of an upload are gone (finished, discarded, swept); with
// `partPrefix` only those below it (one session of a meeting).
export async function releaseStaged(kind: StagingKind, upload: string, partPrefix?: string) {
  if (partPrefix === undefined) await orm.delete(s).where(and(eq(s.kind, kind), eq(s.upload_id, upload)));
  else await orm.delete(s).where(and(eq(s.kind, kind), eq(s.upload_id, upload), like(s.part, likePrefix(partPrefix))));
}
// The upload is complete and waits to be processed: it no longer counts as
// open, its bytes still do.
export async function closeStaged(kind: StagingKind, upload: string, partPrefix: string) {
  await orm.update(s).set({ active: 0 }).where(and(eq(s.kind, kind), eq(s.upload_id, upload), like(s.part, likePrefix(partPrefix))));
}
// Rows of uploads nobody added to within the staging's time to live (the
// sweep removed the bytes, or will).
export async function sweepStaged(kind: StagingKind, olderThan: number) {
  await orm.delete(s).where(and(eq(s.kind, kind), lt(s.at, olderThan)));
}
