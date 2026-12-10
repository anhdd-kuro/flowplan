// The fixed predicates of calls' partial indexes, written into the query
// as SQL literals. PostgreSQL's generic plan of a prepared statement uses a
// partial index only when the query states the index's WHERE itself; as
// parameters (`"transcript" = $2`) the plan cannot know they match.
import { sql } from "drizzle-orm";
import { videoClipsTable } from "@/modules/platform/db-schema/video-clips";

// video_clips_pending: a clip whose transcript is still to be made.
export const pendingClips = () => sql`${videoClipsTable.transcript} = 'pending'`;
