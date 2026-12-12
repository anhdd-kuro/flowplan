// Default widths of a table's columns (modules/databases/column-widths.ts, #523): the
// title 280, most properties 180, a date as wide as its format needs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultColumnWidth, OTHER_COLUMN, TITLE_COLUMN } from "../modules/databases/column-widths";

test("title and other properties keep their widths", () => {
  assert.equal(defaultColumnWidth({ type: "text" }, true), TITLE_COLUMN);
  assert.equal(TITLE_COLUMN, 280);
  for (const type of ["text", "number", "select", "person", "url"] as const)
    assert.equal(defaultColumnWidth({ type }, false), OTHER_COLUMN);
  assert.equal(OTHER_COLUMN, 180);
  // A date as the first column is still the title.
  assert.equal(defaultColumnWidth({ type: "date" }, true), 280);
});

test("a date column fits its format, with or without time", () => {
  const width = (format: string, noTime?: boolean, timeFormat?: "24" | "12") =>
    defaultColumnWidth({ type: "date", format, noTime, timeFormat }, false);
  for (const format of ["", "long", "iso", "eu", "us", "other"]) {
    assert.equal(width(format, true), 130);
    assert.equal(width(format), 220);
    assert.equal(width(format, false, "12"), 220);
    assert.equal(width(format, false, "24"), 220);
  }
});

test("created and edited time always have a time", () => {
  assert.equal(defaultColumnWidth({ type: "created_at" }, false), 220);
  assert.equal(defaultColumnWidth({ type: "updated_at", format: "eu", noTime: true }, false), 220);
});
