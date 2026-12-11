import assert from "node:assert/strict";
import test from "node:test";
import { fieldForQuestionType, type SurveyType } from "../modules/database-model/survey";

test("changing the question format keeps answers in a compatible property", () => {
  for (const [from, to] of [["short", "time"], ["yesno", "dropdown"], ["ranking", "multiple"], ["rating", "number"], ["matrix", "matrix"]] as const) {
    assert.equal(fieldForQuestionType({ id: "q", field: "saved", type: from }, to), "saved");
  }
});

test("a stored question gets a new property when the answer shape changes", () => {
  const changes: [SurveyType, SurveyType][] = [["single", "matrix"], ["matrix", "dropdown"], ["short", "email"], ["multiple", "single"]];
  for (const [from, to] of changes) {
    assert.equal(fieldForQuestionType({ id: "q", field: "saved", type: from }, to), `new:q-${to}`);
    assert.equal(fieldForQuestionType({ id: "q", field: "new:q", type: from }, to), "new:q");
  }
});
