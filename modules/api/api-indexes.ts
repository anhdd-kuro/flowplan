// The fixed predicates of partial indexes that api.ts's queries state,
// written into the query as SQL literals. PostgreSQL's generic plan of a
// prepared statement uses a partial index only when the query states the
// index's WHERE itself; as a parameter (`"access" <> $2`) the plan cannot
// know it matches.
import { sql } from "drizzle-orm";
import { rowsTable } from "@/modules/platform/db-schema/rows";

// rows_restricted: a record with its own rights.
export const restrictedRows = () => sql`${rowsTable.access} <> 'inherit'`;
