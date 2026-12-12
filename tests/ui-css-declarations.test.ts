import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

function lintCss(cwd: string) {
  return spawnSync(process.execPath, [resolve("scripts/lint-css.mjs")], { cwd, encoding: "utf8" });
}

test("app and module styles contain no @apply directives", () => {
  const result = lintCss(process.cwd());
  assert.equal(result.status, 0, result.stderr);
});

test("CSS lint reports every @apply location and ignores comments, strings and other directives", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "lint-css-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "app"));
  mkdirSync(join(cwd, "modules/example/ui"), { recursive: true });
  writeFileSync(join(cwd, "app/base.css"), '/* @apply flex; */ .a { content: "@apply"; } @apply-more x;');
  writeFileSync(join(cwd, "modules/example/ui/card.css"), "@media screen { .card {\n  @ApPlY flex;\n  @apply grid; } }");
  writeFileSync(join(cwd, "app/page.css"), "@apply hidden;");
  const result = lintCss(cwd);
  assert.equal(result.status, 1);
  const lines = result.stderr.trim().split("\n");
  assert.deepEqual(lines.map((line) => line.split(" ")[0]), [
    "app/page.css:1:1",
    "modules/example/ui/card.css:2:3",
    "modules/example/ui/card.css:3:3",
  ]);
  for (const line of lines) assert.match(line, /\[css\/no-apply\].*utility classes/);
});
