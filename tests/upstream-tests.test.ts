// Upstream's tests as the measure of a sync (.claude/skills/sync-upstream/upstream-tests.mjs):
// every upstream file under tests/ is upstream's (after move.mjs), or rewrites.json says why
// the fork's differs. Without that, a fork edit could quietly drop the assertion that would
// catch a change the fork failed to port.
import test from "node:test";
import assert from "node:assert/strict";
import { blobOf, check, lastReviewed, readFork, readLedger, readRewrites } from "../.claude/skills/sync-upstream/upstream-tests.mjs";

const A = Buffer.from("upstream\n");
const B = Buffer.from("fork\n");
const ledger = { files: { "tests/a.test.ts": blobOf(A), "tests/b.test.ts": blobOf(A), "tests/c.test.ts": blobOf(A) } };
const record = (from: string) => ({ from, names: [], to: [from], note: "why" });

test("the blob id is git's", () => {
  // `git hash-object` of the same content
  assert.equal(blobOf(A), "045951300cf4890e4273f294da20894d587b9ad1");
  assert.equal(blobOf(Buffer.from("")), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
});

test("identical, recorded, changed without a record, deleted without a record, stale record", () => {
  const files: Record<string, Buffer | null> = { "tests/a.test.ts": A, "tests/b.test.ts": B, "tests/c.test.ts": null };
  const bare = check(ledger, [], (f: string) => files[f]);
  assert.equal(bare.same, 1);
  assert.deepEqual(
    bare.problems.map((p: { file: string; kind: string }) => [p.file, p.kind]),
    [
      ["tests/b.test.ts", "changed"],
      ["tests/c.test.ts", "deleted"],
    ],
  );
  const recorded = check(ledger, [record("tests/b.test.ts"), record("tests/c.test.ts")], (f: string) => files[f]);
  assert.deepEqual([recorded.same, recorded.recorded, recorded.problems.length], [1, 2, 0]);
  // Upstream's version again (upstream took the fork's fix, or the fork restored it): the record goes.
  const stale = check(ledger, [record("tests/a.test.ts")], (f: string) => (f === "tests/a.test.ts" ? A : files[f]));
  assert.ok(stale.problems.some((p: { file: string; kind: string }) => p.file === "tests/a.test.ts" && p.kind === "stale"));
});

test("every upstream test file is upstream's, or rewrites.json says why it differs", () => {
  const { problems } = check(readLedger(), readRewrites(), readFork);
  assert.deepEqual(
    problems.map((p: { file: string; text: string }) => `${p.file} ${p.text}`),
    [],
    "restore upstream's version, or add a rewrites.json entry (from = to = the test file, note = why); see .claude/skills/sync-upstream/SKILL.md step 6",
  );
});

test("upstream-tests.json is of the last upstream merge", (t) => {
  const reviewed = lastReviewed();
  // A shallow clone (CI) does not have the merge commit.
  if (!reviewed) return t.skip("no Upstream-Reviewed: trailer in this history");
  assert.equal(readLedger().reviewed, reviewed, "run node .claude/skills/sync-upstream/upstream-tests.mjs --write after the merge");
});
