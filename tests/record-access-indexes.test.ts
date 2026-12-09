// PostgreSQL uses a partial index in a generic plan only when the query
// states the index's WHERE as written: rows_restricted's `access<>'inherit'`
// goes into record-access's queries as an SQL literal, not as a parameter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-record-access-indexes-"));
const { orm } = await import("../modules/platform/orm");
const { rowsTable } = await import("../modules/platform/db-schema/rows");
const { restrictedRows } = await import("../modules/record-access/record-access-indexes");

test("the predicate of rows_restricted is a literal", () => {
  const q = orm.select({ id: rowsTable.id }).from(rowsTable).where(restrictedRows()).toSQL();
  assert.match(q.sql, /"rows"\."access" <> 'inherit'/);
  assert.deepEqual(q.params, []);
});

test("record-access's queries do not bind that predicate", () => {
  for (const file of readdirSync("modules/record-access").filter((f) => f.endsWith(".ts"))) {
    const source = readFileSync(join("modules/record-access", file), "utf8");
    assert.doesNotMatch(source, /ne\(rowsTable\.access, "inherit"\)/, file);
  }
});
