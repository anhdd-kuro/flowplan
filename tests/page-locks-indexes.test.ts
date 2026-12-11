// PostgreSQL uses a partial index in a generic plan only when the query
// states the index's WHERE as written: pages_protected's
// `protected_at IS NOT NULL` goes into page-locks' queries as SQL text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-page-locks-indexes-"));
const { orm } = await import("../modules/platform/orm");
const { pagesTable } = await import("../modules/platform/db-schema/pages");
const { protectedPages } = await import("../modules/platform/page-locks-indexes");

test("the predicate of pages_protected is literal", () => {
  const q = orm.select({ id: pagesTable.id }).from(pagesTable).where(protectedPages()).toSQL();
  assert.match(q.sql, /"pages"\."protected_at" is not null/);
  assert.deepEqual(q.params, []);
});

test("page-locks' queries name protected pages through the helper", () => {
  // The lock checks that notifications ask moved to platform (protected-tree.ts, with the helper).
  const files = [
    ...readdirSync("modules/page-locks").filter((f) => f.endsWith(".ts")).map((f) => join("modules/page-locks", f)),
    join("modules/platform", "protected-tree.ts"),
    join("modules/platform", "page-lock-check.ts"),
    join("modules/platform", "lock-ancestors.ts"),
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /isNotNull\(pagesTable\.protected_at\)/, file);
  }
});
