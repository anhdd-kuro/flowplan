// The Drizzle schema (scripts/db-drizzle-schema.mjs) is generated from
// postgres-schema.json and kept current: a migration or an upstream sync
// that changes the schema regenerates it. Its columns are the database's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableColumns, getTableName } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-drizzle-schema-"));
const { database } = await import("../modules/platform/db-driver");
const { generate } = (await import("../scripts/db-drizzle-schema.mjs")) as { generate(): Map<string, string> };

test("the generated files are current", () => {
  execFileSync(process.execPath, ["scripts/db-drizzle-schema.mjs", "--check"], { stdio: "pipe" });
});

test("every table's columns are the database's, in its order", async () => {
  const files = [...generate().keys()];
  assert.ok(files.length > 300);
  for (const file of files) {
    const module = (await import(`../${file}`)) as Record<string, PgTable>;
    const [table] = Object.values(module);
    const columns = Object.values(getTableColumns(table)).map((c) => c.name);
    assert.deepEqual(columns, await database().columns(getTableName(table)), file);
  }
});
