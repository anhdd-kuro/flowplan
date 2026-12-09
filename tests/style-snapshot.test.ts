// scripts/style-snapshot.mjs (fork-owned, Tailwind step, docs/research/tailwind-v4.md §7):
// a comparison that compares nothing is not "no differences", and a state
// named for --only that does not exist is refused before the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffSnapshots as diffUntyped, unexpectedErrors, unknownStates } from "../scripts/style-snapshot.mjs";

type Diff = { total: number; error?: string; states: Record<string, { error?: string; changes: { prop: string; paths: string[] }[] }> };
const diffSnapshots = (a: unknown, b: unknown) => diffUntyped(a as never, b as never) as Diff;

const state = { styles: ["color:red"], elements: { html: [0, "0,0 10×10"] } };
const snapshot = (states: Record<string, unknown>) => ({ meta: {}, states });

test("diff of two snapshots without states is a failure, not 'no differences'", () => {
  const result = diffSnapshots(snapshot({}), snapshot({}));
  assert.ok(result.total > 0);
  assert.match(result.error ?? "", /no states/);
});

test("a state in only one snapshot counts as a difference", () => {
  const result = diffSnapshots(snapshot({ home: state, "home-dark": state }), snapshot({ home: state }));
  assert.equal(result.total, 1);
  assert.equal(result.states["home-dark"].error, "missing in B");
});

test("two equal snapshots have no differences", () => {
  assert.equal(diffSnapshots(snapshot({ home: state }), snapshot({ home: state })).total, 0);
});

test("a state that is an error message accepts only that message, whole, inside its dialog", () => {
  const alert = { dialog: "bericht.html", text: "Die Datei ist zu groß für die Vorschau." };
  const own = { text: alert.text, dialog: "bericht.html" };
  const crash = { text: "Etwas ist schiefgelaufen.", dialog: null };
  assert.deepEqual(unexpectedErrors([own], alert), []);
  // Twice is not the state either.
  assert.deepEqual(unexpectedErrors([own, own], alert), ['shown 2 times: "Die Datei ist zu groß für die Vorschau." in "bericht.html"']);
  // The root error boundary instead of, or next to, the state's message.
  assert.deepEqual(unexpectedErrors([crash], alert), ["Etwas ist schiefgelaufen.", 'not shown: "Die Datei ist zu groß für die Vorschau." in "bericht.html"']);
  assert.deepEqual(unexpectedErrors([own, crash], alert), ["Etwas ist schiefgelaufen."]);
  // The same text outside the dialog, or only part of it: not the state.
  assert.equal(unexpectedErrors([{ ...own, dialog: null }], alert).length, 2);
  assert.equal(unexpectedErrors([{ ...own, text: `${alert.text} Mehr` }], alert).length, 2);
  // A state without a message of its own accepts none.
  assert.deepEqual(unexpectedErrors([own], undefined), ['Die Datei ist zu groß für die Vorschau. (in "bericht.html")']);
  assert.deepEqual(unexpectedErrors([], undefined), []);
});

test("--only names that are not states are reported", () => {
  const states = [{ name: "home" }, { name: "home-dark" }];
  assert.deepEqual(unknownStates("hom-dark,home", states), ["hom-dark"]);
  assert.deepEqual(unknownStates("home,home-dark", states), []);
  assert.deepEqual(unknownStates("home,", states), [""]);
});

test("the build's commit and id come from the standalone build, and a build of another commit is refused", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { buildInfo, staleBuild } = await import("../scripts/style-snapshot.mjs");
  const root = mkdtempSync(join(tmpdir(), "snap-build-"));
  const dir = join(root, ".next", "standalone", ".next");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "BUILD_ID"), "abc123\n");
  writeFileSync(join(dir, "required-server-files.json"), JSON.stringify({ config: { env: { FLOWPLAN_COMMIT: "859c917b8ec147c6", FLOWPLAN_BUILT_AT: "2026-12-09T04:39:21.206Z" } } }));
  const info = buildInfo(".next", root);
  assert.deepEqual(info, { commit: "859c917b8ec147c6", buildId: "abc123", builtAt: "2026-12-09T04:39:21.206Z", dirty: false });
  writeFileSync(join(dir, "required-server-files.json"), JSON.stringify({ config: { env: { FLOWPLAN_COMMIT: "859c917b8ec147c6", FLOWPLAN_SOURCE_DIRTY: "1" } } }));
  assert.equal(buildInfo(".next", root).dirty, true, "a build from uncommitted changes says so");
  assert.equal(staleBuild(info, "859c917b8ec147c6cf8f7857e5010bb77ee88d95"), null);
  assert.match(staleBuild(info, "6d5299a3a0c84f5c614a709a0bd1a90e7f00c3a3") ?? "", /859c917b8ec1.*6d5299a3a0c8/);
  assert.match(staleBuild({ ...info, commit: "" }, "6d5299a3a0c8") ?? "", /no commit/);
});

test("a list item's ::marker is recorded, so a marker colour change shows in the diff", async (t) => {
  const { launchChromium } = await import("../scripts/chromium.mjs");
  const { captureInPage } = await import("../scripts/style-snapshot.mjs");
  const { browser, error } = await launchChromium();
  if (!browser) return t.skip(`no Chromium: ${error}`);
  try {
    const page = await browser.newPage();
    const capture = async (style: string) => {
      await page.setContent(`<style>${style}</style><ol><li>eins</li></ol>`);
      return page.evaluate(captureInPage);
    };
    const a = await capture("");
    const b = await capture("li::marker { color: rgb(255, 0, 0) }");
    const marker = "html>body>ol>li::marker";
    assert.ok(marker in a.elements, `recorded: ${Object.keys(a.elements).join(", ")}`);
    const change = diffSnapshots({ meta: {}, states: { s: a } }, { meta: {}, states: { s: b } }).states.s.changes.find((c) => c.prop === "color");
    assert.deepEqual(change?.paths, [marker]);
  } finally {
    await browser.close();
  }
});
