// PostgreSQL uses a partial index in a generic plan only when the query
// states the index's WHERE as written: the workspaces module's fixed
// predicates go into its queries as SQL text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-workspaces-indexes-"));
const { orm } = await import("../modules/platform/orm");
const { rowsTable } = await import("../modules/platform/db-schema/rows");
const { restrictedRows } = await import("../modules/workspaces/workspaces-indexes");

test("the predicates of the partial indexes are literal", () => {
  const restricted = orm.select({ id: rowsTable.id }).from(rowsTable).where(restrictedRows()).toSQL();
  assert.match(restricted.sql, /"rows"\."access" <> 'inherit'/);
  assert.deepEqual(restricted.params, []);
});

test("the workspaces module's queries name the predicates through the helper", () => {
  for (const file of readdirSync("modules/workspaces").filter((f) => f.endsWith(".ts") && f !== "workspaces-indexes.ts")) {
    const source = readFileSync(join("modules/workspaces", file), "utf8");
    assert.doesNotMatch(source, /ne\((r|rowsTable)\.access, "inherit"\)/, file);
  }
});
