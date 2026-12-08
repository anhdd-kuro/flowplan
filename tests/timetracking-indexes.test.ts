// PostgreSQL uses a partial index in a generic plan only when the query
// states the index's WHERE as written: the running timer of
// time_entries_running goes into time tracking's queries as SQL text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-timetracking-indexes-"));
const { orm } = await import("../modules/platform/orm");
const { timeEntriesTable } = await import("../modules/timetracking/db-schema/time-entries");
const { runningEntries } = await import("../modules/timetracking/timetracking-indexes");

test("the predicate of the partial index is literal", () => {
  const running = orm.select({ id: timeEntriesTable.id }).from(timeEntriesTable).where(runningEntries()).toSQL();
  assert.match(running.sql, /"time_entries"\."end" is null/);
  assert.deepEqual(running.params, []);
});

test("time tracking's queries name the running timer through the helper", () => {
  for (const file of readdirSync("modules/timetracking").filter((f) => f.endsWith(".ts") && f !== "timetracking-indexes.ts")) {
    const source = readFileSync(join("modules/timetracking", file), "utf8");
    assert.doesNotMatch(source, /isNull\(timeEntriesTable\.end\)/, file);
  }
});
