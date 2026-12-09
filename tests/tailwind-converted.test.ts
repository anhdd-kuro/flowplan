// Folders converted to Tailwind (scripts/modules/tailwind-converted.mjs):
// the @source lines of the Tailwind entry, the Oxlint overrides that turn the
// shadcn/* rules on, and the CSS entries of rewrites.json name the same
// folders; and no style sheet styles a converted class again (an upstream
// rule that merged cleanly). The lists are empty until the first module is
// converted, so the logic runs on fixtures as well.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkRepo, folderOf, ignoredConverted, lintFolders, parseJsonc, prefixViolations, sourceFolders, strayTargets } from "../scripts/modules/tailwind-converted.mjs";

const VIEWERS = {
  from: "modules/viewers/ui/html-viewer.css",
  names: ["*"],
  prefixes: ["html-viewer-"],
  to: ["modules/viewers/ui/html-viewer.tsx"],
  note: "Tailwind: the html viewer's styles are utilities in its TSX.",
};

test("this checkout: the converted folders agree, and no style sheet styles a converted class", () => {
  const { problems } = checkRepo();
  assert.deepEqual(problems, []);
});

test("a glob is reduced to its folder", () => {
  assert.equal(folderOf("modules/viewers/ui/**/*.tsx"), "modules/viewers/ui");
  assert.equal(folderOf("modules/viewers/ui/**"), "modules/viewers/ui");
  assert.equal(folderOf("modules/viewers/ui/"), "modules/viewers/ui");
});

test("@source folders are read relative to the entry; not and inline sources are no folders", () => {
  const css = [
    '@import "tailwindcss/utilities.css" layer(utilities) source(none);',
    '@source "../../viewers/ui";',
    "@source '../../forms/ui/**/*.tsx';",
    '@source not inline("inline fixed sticky grid size-full font-serif font-mono");',
    '@source inline("underline");',
  ].join("\n");
  assert.deepEqual(sourceFolders(css, "modules/ui/ui/tailwind.css"), ["modules/forms/ui", "modules/viewers/ui"]);
});

test("Oxlint's config is read with its comments; only overrides with shadcn rules on count", () => {
  const config = parseJsonc(`// converted folders
{
  "jsPlugins": ["@shadcn/lint"], /* no rule at the root */
  "overrides": [
    { "files": ["modules/viewers/ui/**"], "rules": { "shadcn/no-unknown-classes": "error" } },
    { "files": ["modules/forms/ui/**"], "rules": { "shadcn/no-raw-colors": "off" } },
    { "files": ["tests/**"], "rules": { "eslint/no-debugger": "error" } },
    { "files": ["modules/ai/ui/*.tsx"], "rules": { "shadcn/no-raw-colors": ["warn", {}] } },
    { "files": ["modules/forms/ui/form-view.tsx"], "rules": { "shadcn/no-raw-colors": "error" } }
  ]
}`);
  const { folders, problems } = lintFolders(config);
  assert.deepEqual(folders, ["modules/ai/ui", "modules/forms/ui/form-view.tsx", "modules/viewers/ui"]);
  assert.deepEqual(problems, ['.oxlintrc.json: override files "modules/ai/ui/*.tsx" is not "<folder>/**" or a file']);
});

test("a file stands for itself while the rest of its folder is not converted", () => {
  assert.deepEqual(sourceFolders('@source "../../viewers/ui/viewer-state.tsx";\n', "modules/ui/ui/tailwind.css"), ["modules/viewers/ui/viewer-state.tsx"]);
  const on = { files: ["modules/viewers/ui/viewer-state.tsx"], rules: { "shadcn/no-unknown-classes": "error" } };
  assert.deepEqual(lintFolders({ overrides: [on] }), { folders: ["modules/viewers/ui/viewer-state.tsx"], problems: [] });
  // Its folder turned off afterwards turns the file off too.
  assert.equal(lintFolders({ overrides: [on, { files: ["modules/viewers/ui/**"], rules: { "shadcn/no-unknown-classes": "off" } }] }).problems.length, 1);
  assert.deepEqual(strayTargets([{ ...VIEWERS, to: ["modules/viewers/ui/viewer-state.tsx"] }], ["modules/viewers/ui/viewer-state.tsx"]), []);
  assert.equal(strayTargets([{ ...VIEWERS, to: ["modules/viewers/ui/html-viewer.tsx"] }], ["modules/viewers/ui/viewer-state.tsx"]).length, 1);
});

test("a later override that turns a shadcn rule off again is a problem (later overrides win)", () => {
  const on = { files: ["modules/viewers/ui/**"], rules: { "shadcn/no-unknown-classes": "error" } };
  const later = (files: string[], level: string) => ({ files, rules: { "shadcn/no-unknown-classes": level } });
  assert.deepEqual(lintFolders({ overrides: [on, later(["modules/viewers/ui/legacy/**"], "off")] }).problems, [
    '.oxlintrc.json: override 2 turns shadcn/no-unknown-classes off for "modules/viewers/ui/legacy/**", after override 1 turned it on for "modules/viewers/ui/**"',
  ]);
  assert.equal(lintFolders({ overrides: [on, later(["**/*.tsx"], "off")] }).problems.length, 1);
  // Off first, then on: the later one wins, no problem; another folder: no problem.
  assert.deepEqual(lintFolders({ overrides: [later(["modules/viewers/ui/**"], "off"), on, later(["modules/forms/ui/**"], "off")] }).problems, []);
});

test("an ignore pattern that matches a converted file is a problem", () => {
  const patterns = ["node_modules/**", "dist/**", "modules/viewers/**", "legacy", "!modules/viewers/ui/keep.tsx"];
  const files = ["modules/viewers/ui/html-viewer.tsx", "modules/viewers/ui/legacy/old.tsx"];
  assert.deepEqual(ignoredConverted(patterns, ["modules/viewers/ui"], files), [
    '.oxlintrc.json: ignorePatterns "modules/viewers/**" excludes converted files (modules/viewers/ui/html-viewer.tsx)',
    '.oxlintrc.json: ignorePatterns "legacy" excludes converted files (modules/viewers/ui/legacy/old.tsx)',
  ]);
  assert.deepEqual(ignoredConverted(["node_modules/**", "integrations/n8n/**"], ["modules/viewers/ui"], files), []);
});

test("a CSS entry's code must lie in a converted folder; CSS targets may lie anywhere", () => {
  const rewrites = [
    VIEWERS,
    { from: "app/globals.css", selectors: [".dropdown"], to: ["modules/ui/ui/tailwind.css"], note: "Tailwind: facade." },
    { from: "modules/platform/db.ts", names: ["statement"], to: "modules/platform/db.ts", note: "Drizzle: not CSS." },
  ];
  assert.deepEqual(strayTargets(rewrites, ["modules/viewers/ui"]), []);
  assert.equal(strayTargets(rewrites, []).length, 1);
  assert.match(strayTargets(rewrites, [])[0], /html-viewer\.tsx is not in a converted folder/);
});

test("a rule using a converted class prefix is reported, except in the entry's own CSS targets", () => {
  const sheets = [
    { path: "app/globals.css", text: ".frame { color: red }\n@media (max-width: 600px) {\n  .page .html-viewer-frame { width: 100% }\n}\n" },
    { path: "modules/ui/ui/tailwind.css", text: "@layer components { .html-viewer-kept { display: block } }\n" },
    { path: "app/other.css", text: ".html-viewer { color: red }\n" }, // the prefix needs the dash
  ];
  const entries = [{ ...VIEWERS, to: [...VIEWERS.to, "modules/ui/ui/tailwind.css"] }];
  assert.deepEqual(prefixViolations(sheets, entries), [
    "app/globals.css: @media (max-width: 600px) › .page .html-viewer-frame uses .html-viewer-frame, converted to Tailwind (modules/viewers/ui/html-viewer.css → modules/viewers/ui/html-viewer.tsx, modules/ui/ui/tailwind.css)",
  ]);
  assert.deepEqual(prefixViolations(sheets, [{ ...VIEWERS, prefixes: [] }]), []);
});

test("a converted class is found in attribute selectors, escaped idents and @scope preludes", () => {
  const sheets = [
    { path: "app/a.css", text: '[class~="html-viewer-frame"] { gap: 0 }\n' },
    { path: "app/b.css", text: ".\\68 tml-viewer-frame { gap: 0 }\n" },
    { path: "app/c.css", text: "@scope (.html-viewer-frame) {\n  .child { gap: 0 }\n}\n" },
  ];
  assert.deepEqual(prefixViolations(sheets, [VIEWERS]).map((v) => v.split(":")[0]), ["app/a.css", "app/b.css", "app/c.css"]);
});

// A whole checkout, with git: one converted folder, then each place drifting.
test("a fixture checkout: agreement, then each kind of drift", () => {
  const root = mkdtempSync(join(tmpdir(), "flowplan-tw-converted-"));
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const oxlint = (files: string[]) => JSON.stringify({ jsPlugins: ["@shadcn/lint"], overrides: files.map((f) => ({ files: [f], rules: { "shadcn/no-unknown-classes": "error" } })) });
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    write("modules/ui/ui/tailwind.css", '@source "../../viewers/ui";\n');
    write(".oxlintrc.json", `// converted\n${oxlint(["modules/viewers/ui/**"])}`);
    write(".claude/skills/sync-upstream/rewrites.json", JSON.stringify({ rewrites: [VIEWERS] }));
    write("app/globals.css", ".frame { color: red }\n");
    execFileSync("git", ["add", "-A"], { cwd: root });
    assert.deepEqual(checkRepo(root), { folders: ["modules/viewers/ui"], problems: [] });

    write(".oxlintrc.json", oxlint(["modules/forms/ui/**"]));
    assert.deepEqual(checkRepo(root).problems, [
      'modules/viewers/ui: in @source of modules/ui/ui/tailwind.css, but no .oxlintrc.json override turns the shadcn/* rules on for "modules/viewers/ui/**"',
      "modules/forms/ui: linted as converted in .oxlintrc.json, but not an @source of modules/ui/ui/tailwind.css",
    ]);

    write(".oxlintrc.json", oxlint(["modules/viewers/ui/**"]));
    write("app/globals.css", ".frame { color: red }\n.html-viewer-bar { gap: 4px }\n");
    assert.deepEqual(checkRepo(root).problems, [
      "app/globals.css: .html-viewer-bar uses .html-viewer-bar, converted to Tailwind (modules/viewers/ui/html-viewer.css → modules/viewers/ui/html-viewer.tsx)",
    ]);

    write("app/globals.css", ".frame { color: red }\n");
    // Oxlint skips the converted folder: it would exit 0 with nothing checked.
    write(".oxlintrc.json", JSON.stringify({ ...JSON.parse(oxlint(["modules/viewers/ui/**"])), ignorePatterns: ["modules/**"] }));
    assert.deepEqual(checkRepo(root).problems, ['.oxlintrc.json: ignorePatterns "modules/**" excludes converted files (modules/viewers/ui/…)']);

    write("modules/ui/ui/tailwind.css", "/* nothing converted */\n");
    write(".oxlintrc.json", oxlint([]));
    assert.match(checkRepo(root).problems.join("\n"), /html-viewer\.tsx is not in a converted folder \(none\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
