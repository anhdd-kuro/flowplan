// The port list (.claude/skills/sync-upstream/port-list.mjs): upstream hunks attributed to
// top-level declarations and classified against the fork's provenance data,
// on inline fixtures (no upstream remote needed).
import test from "node:test";
import assert from "node:assert/strict";
import { analyzeFile, attribute, forkPathOf, parseFiles, parseHunks } from "../.claude/skills/sync-upstream/port-list.mjs";

type Item = { category: string; declaration?: string; kind?: string; to?: string; note?: string; derived?: boolean; diff?: string; hint?: { to: string; reasons: string[] }[] };

const lines = (...xs: string[]) => `${xs.join("\n")}\n`;
// Upstream lib/journal-extras.ts before and after: a private helper changes, a
// function that uses it is added next to two moved exports, one unrelated
// function changes, one is removed and one added.
const BASE = lines(
  'import { db } from "./db";',
  "async function pageShields(id: string) {",
  "  return new Set([id]);",
  "}",
  "export async function shieldsCover(a: string) {",
  "  return (await pageShields(a)).size;",
  "}",
  'export const SHIELDED_FILE = "x";',
  "export function journalTitle() {",
  '  return "j";',
  "}",
  "export function oldHelper() {",
  "  return 1;",
  "}",
);
const TIP = lines(
  'import { db } from "./db";',
  'import { log } from "./log";',
  "async function pageShields(id: string) {",
  '  return new Set([id, "p"]);',
  "}",
  "export async function shieldsCover(a: string) {",
  "  return (await pageShields(a)).size;",
  "}",
  "// Whether the page is shielded.",
  "export async function pageShielded(id: string) {",
  "  return (await pageShields(id)).size > 0;",
  "}",
  'export const SHIELDED_FILE = "x";',
  "export function journalTitle() {",
  '  return "journal";',
  "}",
  "export function standalone() {",
  "  return 2;",
  "}",
);
const DIFF = lines(
  "diff --git a/lib/journal-extras.ts b/lib/journal-extras.ts",
  "--- a/lib/journal-extras.ts",
  "+++ b/lib/journal-extras.ts",
  '@@ -1,0 +2 @@ import { db } from "./db";',
  '+import { log } from "./log";',
  "@@ -3 +4 @@ async function pageShields(id: string) {",
  "-  return new Set([id]);",
  '+  return new Set([id, "p"]);',
  "@@ -7,0 +9,4 @@ export async function shieldsCover(a: string) {",
  "+// Whether the page is shielded.",
  "+export async function pageShielded(id: string) {",
  "+  return (await pageShields(id)).size > 0;",
  "+}",
  "@@ -10 +15 @@ export function journalTitle() {",
  '-  return "j";',
  '+  return "journal";',
  "@@ -12,2 +17,2 @@ export function journalTitle() {",
  "-export function oldHelper() {",
  "-  return 1;",
  "+export function standalone() {",
  "+  return 2;",
);
const FROM = "modules/journal/journal-extras.ts";
const TO = "modules/page-locks/page-locks.ts";
// The fork at HEAD: the lock code (with its private helper) lives in TO.
const FORK_TEXT: Record<string, string> = {
  [FROM]: lines('import { db } from "@/modules/platform/db";', "export function journalTitle() {", '  return "j";', "}", "export function standalone2() {}"),
  [TO]: lines("async function pageShields(id: string) {", "  return new Set([id]);", "}", "export async function shieldsCover(a: string) {}", 'export const SHIELDED_FILE = "x";'),
};
const REDIRECTS = [{ from: FROM, to: TO, names: ["shieldsCover", "SHIELDED_FILE"] }];

const parsed = parseFiles([
  { id: "base", file: "lib/journal-extras.ts", text: BASE },
  { id: "tip", file: "lib/journal-extras.ts", text: TIP },
  ...Object.entries(FORK_TEXT).map(([file, text]) => ({ id: file, file, text })),
]);
const hunks = parseHunks(DIFF).get("lib/journal-extras.ts");
type Decl = { names: string[] };
const namesIn = (decls: Decl[]) => new Set<string>(decls.flatMap((d) => d.names));
const forkNames = (overrides: Record<string, string | null> = {}) => ({
  names: (p: string): Set<string> | null => {
    if (p in overrides) return overrides[p] === null ? null : namesIn(parseFiles([{ id: p, file: p, text: overrides[p] as string }]).get(p));
    return parsed.has(p) ? namesIn(parsed.get(p)) : null;
  },
});
const analyze = (extra: Record<string, unknown> = {}): Item[] =>
  analyzeFile({ file: "lib/journal-extras.ts", status: "M", forkFile: FROM, baseDecls: parsed.get("base"), tipDecls: parsed.get("tip"), hunks, fork: forkNames(), redirects: REDIRECTS, ...extra });
const byName = (items: Item[]) => Object.fromEntries(items.map((i) => [i.declaration, i]));

test("parseHunks reads -U0 hunks with omitted counts", () => {
  assert.deepEqual(
    hunks.map((h: { oldStart: number; oldCount: number; newStart: number; newCount: number }) => [h.oldStart, h.oldCount, h.newStart, h.newCount]),
    [[1, 0, 2, 1], [3, 1, 4, 1], [7, 0, 9, 4], [10, 1, 15, 1], [12, 2, 17, 2]],
  );
});

test("hunks are attributed to their enclosing declaration, leading comments included", () => {
  const got = Object.fromEntries(attribute(hunks, parsed.get("base"), parsed.get("tip")).map((c: { key: string; kind: string }) => [c.key, c.kind]));
  assert.deepEqual(got, {
    "(module scope)": "changed",
    pageShields: "changed",
    pageShielded: "added",
    journalTitle: "changed",
    oldHelper: "removed",
    standalone: "added",
  });
});

test("an added declaration that uses and sits next to moved code is new-in-split-file, with the destination as hint", () => {
  const items = byName(analyze());
  assert.equal(items.pageShielded.category, "new-in-split-file");
  assert.deepEqual(items.pageShielded.hint, [{ to: TO, reasons: ["uses pageShields", "next to shieldsCover", "next to SHIELDED_FILE"] }]);
  assert.match(items.pageShielded.diff ?? "", /\+export async function pageShielded/);
  assert.doesNotMatch(items.pageShielded.diff ?? "", /^-/m);
});

test("a private helper moved along with the exports is derived from the fork's files", () => {
  const items = byName(analyze());
  assert.equal(items.pageShields.category, "moved");
  assert.equal(items.pageShields.to, TO);
  assert.equal(items.pageShields.derived, true);
});

test("a name listed in redirects.json is moved", () => {
  const items = byName(analyze({ redirects: [{ ...REDIRECTS[0], names: [...REDIRECTS[0].names, "journalTitle"] }] }));
  assert.equal(items.journalTitle.category, "moved");
  assert.equal(items.journalTitle.to, TO);
});

test("what still lives in the fork file, or upstream removed, or is new and unrelated, is auto", () => {
  const items = byName(analyze());
  for (const name of ["(module scope)", "journalTitle", "oldHelper", "standalone"]) assert.equal(items[name].category, "auto", name);
});

test("a name listed in rewrites.json is rewritten, with the note and its own diff", () => {
  const rewrites = [{ from: FROM, names: ["journalTitle"], to: ["modules/journal/title.ts"], note: "the fork builds titles itself." }];
  const items = byName(analyze({ rewrites }));
  assert.equal(items.journalTitle.category, "rewritten");
  assert.equal(items.journalTitle.to, "modules/journal/title.ts");
  assert.equal(items.journalTitle.note, "the fork builds titles itself.");
  assert.equal(items.journalTitle.diff, ['@@ -10 +15 @@ export function journalTitle() {', '-  return "j";', '+  return "journal";'].join("\n"));
});

test("a changed declaration the fork deleted without a record is gone; so is everything in a deleted fork file", () => {
  const without = byName(analyzeFile({ file: "lib/journal-extras.ts", status: "M", forkFile: FROM, baseDecls: parsed.get("base"), tipDecls: parsed.get("tip"), hunks, fork: forkNames({ [FROM]: "export const other = 1;\n" }), redirects: REDIRECTS }));
  assert.equal(without.journalTitle.category, "gone");
  const deleted = analyzeFile({ file: "lib/journal-extras.ts", status: "M", forkFile: FROM, baseDecls: parsed.get("base"), tipDecls: parsed.get("tip"), hunks, fork: forkNames({ [FROM]: null }), redirects: [] }) as Item[];
  // A declaration upstream removed has nothing left to port.
  assert.deepEqual([...new Set(deleted.filter((i) => i.kind !== "removed").map((i) => i.category))], ["gone"]);
  assert.equal(byName(deleted).oldHelper.category, "auto");
});

test("a new upstream file is one auto item", () => {
  assert.deepEqual(analyzeFile({ file: "lib/x.ts", status: "A", forkFile: "modules/x/x.ts", hunks: [], fork: forkNames() }), [
    { category: "auto", file: "lib/x.ts", forkFile: "modules/x/x.ts", status: "A", declaration: "(new file)", kind: "added" },
  ]);
});

test("fork paths follow modules.json and move.mjs's folder rules", () => {
  const assigned = { "lib/db.ts": "platform", "app/chat.css": "chat" };
  assert.deepEqual(forkPathOf("lib/db.ts", assigned), { path: "modules/platform/db.ts" });
  assert.deepEqual(forkPathOf("components/chat/chat-view.tsx", assigned), { path: "modules/chat/ui/chat-view.tsx" });
  assert.deepEqual(forkPathOf("app/chat.css", assigned), { path: "modules/chat/ui/chat.css" });
  assert.deepEqual(forkPathOf("package.json", assigned), { path: "package.json" });
  assert.deepEqual(forkPathOf("lib/new-thing.ts", assigned), { unmapped: "not in modules.json" });
  assert.deepEqual(forkPathOf("lib/brand-new/x.ts", assigned), { unmapped: "no folder rule for lib/brand-new in move.mjs" });
  assert.match(forkPathOf("app/video.css", assigned, new Set(["app/video.css"])).unmapped ?? "", /style sheet/);
});

// The fork's own records: an upstream edit to one of these declarations
// must come back as rewritten, not merged as auto (or gone, for a removed one).
test("the declarations the Drizzle pilot re-implemented are recorded as rewritten", async () => {
  const { readFileSync } = await import("node:fs");
  const rewrites = JSON.parse(readFileSync(".claude/skills/sync-upstream/rewrites.json", "utf8")).rewrites;
  const recorded: Record<string, string[]> = {
    "modules/platform/db.ts": ["statement", "sqliteAll", "NOTIFICATION_INSERT", "notificationParams", "notificationParamIndex", "noteNotificationInsert"],
    "modules/study/study-stats.ts": ["placeholders"],
  };
  for (const [forkFile, names] of Object.entries(recorded)) {
    const decl = (name: string, n: number) => `export function ${name}() {\n  return ${n};\n}`;
    const base = lines(...names.map((name) => decl(name, 1)));
    const tip = lines(...names.map((name) => decl(name, 2)));
    const diff = lines(
      "diff --git a/lib/x.ts b/lib/x.ts",
      "--- a/lib/x.ts",
      "+++ b/lib/x.ts",
      ...names.flatMap((name, i) => [`@@ -${i * 3 + 2} +${i * 3 + 2} @@ export function ${name}() {`, "-  return 1;", "+  return 2;"]),
    );
    const files = parseFiles([
      { id: "base", file: "lib/x.ts", text: base },
      { id: "tip", file: "lib/x.ts", text: tip },
    ]);
    // The fork no longer has these names in the file (study-stats' placeholders is gone).
    const fork = { names: () => new Set<string>() };
    const items = analyzeFile({ file: "lib/x.ts", status: "M", forkFile, baseDecls: files.get("base"), tipDecls: files.get("tip"), hunks: parseHunks(diff).get("lib/x.ts"), fork, rewrites }) as Item[];
    assert.deepEqual(
      items.map((i) => [i.declaration, i.category]),
      names.map((name) => [name, "rewritten"]),
      forkFile,
    );
  }
});
