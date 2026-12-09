// PostgreSQL uses a partial index in a generic plan only when the query
// states the index's WHERE as written: the mobile module's fixed predicates
// go into its queries as SQL text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-mobile-indexes-"));
const { orm } = await import("../modules/platform/orm");
const { mobileWidgetPushTable } = await import("../modules/notifications/db-schema/mobile-widget-push");
const { timeEntriesTable } = await import("../modules/platform/db-schema/time-entries");
const { pendingWidgetPush, runningTimeEntries } = await import("../modules/mobile/mobile-indexes");

test("the predicates of the partial indexes are literal", () => {
  const pending = orm.select({ id: mobileWidgetPushTable.device_id }).from(mobileWidgetPushTable).where(pendingWidgetPush()).toSQL();
  assert.match(pending.sql, /"mobile_widget_push"\."pending_since" is not null/);
  assert.deepEqual(pending.params, []);
  const running = orm.select({ id: timeEntriesTable.id }).from(timeEntriesTable).where(runningTimeEntries()).toSQL();
  assert.match(running.sql, /"time_entries"\."end" is null/);
  assert.deepEqual(running.params, []);
});

test("the mobile module's queries name the predicates through the helper", () => {
  for (const file of readdirSync("modules/mobile").filter((f) => f.endsWith(".ts") && f !== "mobile-indexes.ts")) {
    const source = readFileSync(join("modules/mobile", file), "utf8");
    assert.doesNotMatch(source, /isNotNull\((w|mobileWidgetPushTable)\.pending_since\)/, file);
    assert.doesNotMatch(source, /isNull\((t|te|timeEntriesTable)\.end\)/, file);
  }
});
