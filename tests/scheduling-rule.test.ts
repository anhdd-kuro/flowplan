// The repeat that editing a meeting (modules/scheduling/ui/meeting-dialog.tsx)
// and "Meeting planen" send: one rule (meetingRule), always one the server
// takes (recurrenceSchema) – a count typed below 2 used to reach the server
// from the edit dialog and fail there with 400.
import { test } from "node:test";
import assert from "node:assert/strict";
import { meetingRule } from "../modules/scheduling/meeting-wizard";
import { recurrenceSchema } from "../modules/shared/recurrence";

const repeat = (patch: Partial<Parameters<typeof meetingRule>[0]>) => meetingRule({ freq: "weekly", interval: 1, until: "", count: "", ...patch });

test("repeat: out-of-range counts and intervals become the nearest the server takes", () => {
  for (const [patch, rule] of [
    [{ count: 1 }, { freq: "weekly", interval: 1, count: 2 }],
    [{ count: 5000 }, { freq: "weekly", interval: 1, count: 1000 }],
    [{ interval: 0 }, { freq: "weekly", interval: 1 }],
    [{ interval: 250 }, { freq: "weekly", interval: 99 }],
  ] as const) {
    const made = repeat(patch);
    assert.deepEqual(made, rule);
    assert.ok(recurrenceSchema.safeParse(made).success, JSON.stringify(made));
  }
});

test("repeat: no frequency is no rule; an end date wins over a count", () => {
  assert.equal(repeat({ freq: "" }), null);
  assert.deepEqual(repeat({ until: "2030-06-01", count: 3 }), { freq: "weekly", interval: 1, until: "2030-06-01" });
});
