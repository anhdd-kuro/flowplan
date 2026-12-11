// scripts/style-snapshot.mjs (fork-owned, Tailwind step, docs/research/tailwind-v4.md §7):
// a comparison that compares nothing is not "no differences", and a state
// named for --only that does not exist is refused before the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffSnapshots as diffUntyped, load, pinLiveAdmin, save, unexpectedErrors, unknownStates } from "../scripts/style-snapshot.mjs";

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

test("the administration's live measurements are the same on every run, times are kept", () => {
  const summary = (requests: number, bytes: number) => ({ charts: { requests24h: [null, requests], errors24h: [null, 0] }, push: { hourly: [requests] }, storage: { bytes, databaseBytes: bytes, uploadBytes: 0, backup: { lastAt: 5 } } });
  assert.deepEqual(pinLiveAdmin("/api/admin/summary", summary(3, 100)), pinLiveAdmin("/api/admin/summary", summary(70, 2000)));
  const monitoring = (cpu: number | null, rss: number) => ({ at: 9, server: { series: { bucketMs: 300000, points: [{ at: 1, cpu, rss }] } }, system: { instances: [{ seenAt: 7, rssMb: rss }] } });
  const a = pinLiveAdmin("/api/admin/monitoring", monitoring(null, 5)) as ReturnType<typeof monitoring>;
  assert.deepEqual(a, pinLiveAdmin("/api/admin/monitoring", monitoring(0.4, 900)));
  assert.equal(a.server.series.bucketMs, 300000);
  assert.equal(a.server.series.points[0].at, 1);
  assert.equal(a.system.instances[0].seenAt, 7);
  assert.equal(typeof a.server.series.points[0].cpu, "number");
  const storage = (bytes: number) => ({ checkedAt: "x", local: { database: [{ name: "db", bytes }] } });
  assert.deepEqual(pinLiveAdmin("/api/admin/storage", storage(1)), pinLiveAdmin("/api/admin/storage", storage(2)));
  // Other answers pass unchanged.
  assert.deepEqual(pinLiveAdmin("/api/admin/operations", { workers: [{ lastRun: 3 }] }), { workers: [{ lastRun: 3 }] });
});

test("the capture states set their own settings, so a filtered run preserves the initial ones", async () => {
  const { STATES } = (await import("../scripts/style-snapshot-states.mjs")) as {
    STATES: { name: string; prepare?: (command: (data: Record<string, unknown>) => Promise<unknown>, ids: Record<string, unknown>, admin: unknown) => Promise<unknown> }[];
  };
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  // workspace-look's prepare purges fixture pages and banners in the data dir.
  const data = mkdtempSync(join(tmpdir(), "snap-capture-"));
  const db = new DatabaseSync(join(data, "flowplan.sqlite"));
  db.exec("CREATE TABLE pages (id TEXT, title TEXT, deleted_at TEXT); CREATE TABLE users (demo_until TEXT); INSERT INTO users VALUES (NULL);");
  db.close();
  // The seed's initial settings, mutated by the prepares' commands.
  const settings: Record<string, unknown> = { aiEnabled: false, startScreen: "home", settingsLevel: "normal" };
  let seq = 0;
  const command = async (body: Record<string, unknown>) => {
    if (body.action === "admin.ai") settings.aiEnabled = (body.settings as { enabled?: unknown } | undefined)?.enabled;
    else if (body.action === "profile.startScreen") settings.startScreen = body.startScreen;
    else if (body.action === "profile.settingsLevel") settings.settingsLevel = body.level;
    else if (body.action === "page.create") return { id: `created-${++seq}` };
    return {};
  };
  const ids: Record<string, unknown> = { workspaceId: "ws", spaceId: "sp", databaseId: "db", aiBase: "http://ai.invalid" };
  const admin = {
    data,
    origin: "http://x.invalid",
    api: { post: async (_url: string, opts: { data: { action?: string } }) => ({ ok: () => true, json: async () => (opts.data?.action === "banners.list" ? { banners: [] } : {}) }) },
  };
  // A filtered run: only the named states' prepares, in STATES order.
  const runOnly = async (...names: string[]) => {
    const wanted = new Set(names);
    for (const state of STATES) if (wanted.has(state.name)) await state.prepare?.(command, ids, admin);
  };
  await runOnly("capture-quick-ai", "phone-start-capture");
  assert.equal(settings.aiEnabled, false, "the start screen does not inherit the AI state above it");
  assert.equal(settings.startScreen, "capture");
  await runOnly("phone-settings-clipper");
  assert.equal(settings.startScreen, "home", "the phone clipper state restores the start screen on its own");
  await runOnly("settings-inbound-mail", "workspace-look");
  assert.equal(settings.settingsLevel, "normal", "the look cleanup restores the level after the inbound-mail state");
  assert.equal(settings.startScreen, "home");
  assert.equal(settings.aiEnabled, false);
});

test("a snapshot is saved as lines and loads again, also in the old one-object form", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { gzipSync } = await import("node:zlib");
  const dir = mkdtempSync(join(tmpdir(), "style-snapshot-"));
  const result = { meta: { commit: "abc" }, states: { one: state, two: { ...state, error: "x" } } };
  await save(join(dir, "new.json.gz"), result);
  assert.deepEqual(await load(join(dir, "new.json.gz")), result);
  writeFileSync(join(dir, "old.json.gz"), gzipSync(JSON.stringify(result)));
  assert.deepEqual(await load(join(dir, "old.json.gz")), result);
});
