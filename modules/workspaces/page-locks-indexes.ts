// The fixed predicate of the protected pages' partial index, written into
// the query as SQL text. PostgreSQL's generic plan of a prepared statement
// uses a partial index only when the query states the index's WHERE itself.
import { sql } from "drizzle-orm";
import { pagesTable } from "@/modules/platform/db-schema/pages";

// pages_protected: a page marked "Geschützt" (#950).
export const protectedPages = () => sql`${pagesTable.protected_at} is not null`;
