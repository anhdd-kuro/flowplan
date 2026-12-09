// scripts/style-snapshot.mjs (fork-owned, Tailwind step, docs/research/tailwind-v4.md §7):
// a comparison that compares nothing is not "no differences", and a state
// named for --only that does not exist is refused before the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffSnapshots, unknownStates } from "../scripts/style-snapshot.mjs";

const state = { styles: ["color:red"], elements: { html: [0, "0,0 10×10"] } };
const snapshot = (states: Record<string, unknown>) => ({ meta: {}, states });

test("diff of two snapshots without states is a failure, not 'no differences'", () => {
  const result = diffSnapshots(snapshot({}), snapshot({}));
  assert.ok(result.total > 0);
  assert.match(result.error, /no states/);
});

test("a state in only one snapshot counts as a difference", () => {
  const result = diffSnapshots(snapshot({ home: state, "home-dark": state }), snapshot({ home: state }));
  assert.equal(result.total, 1);
  assert.equal(result.states["home-dark"].error, "missing in B");
});

test("two equal snapshots have no differences", () => {
  assert.equal(diffSnapshots(snapshot({ home: state }), snapshot({ home: state })).total, 0);
});

test("--only names that are not states are reported", () => {
  const states = [{ name: "home" }, { name: "home-dark" }];
  assert.deepEqual(unknownStates("hom-dark,home", states), ["hom-dark"]);
  assert.deepEqual(unknownStates("home,home-dark", states), []);
  assert.deepEqual(unknownStates("home,", states), [""]);
});
