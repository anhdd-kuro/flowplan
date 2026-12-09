// Which folders are converted to Tailwind, and the checks that keep the
// three places naming them in step (tests/tailwind-converted.test.ts):
//
//   modules/ui/ui/tailwind.css    `@source "<folder>"`: Tailwind scans the folder for utilities
//   .oxlintrc.json                an override with shadcn/* rules on, files "<folder>/**"
//   sync-upstream/rewrites.json   CSS entries: the upstream rules the folder's code replaced
//
// - the @source folders and the lint folders are the same set;
// - a CSS entry's code targets (`to` that is not CSS) lie in converted folders;
// - no style sheet has a rule using a class prefix a CSS entry lists, except
//   the entry's own CSS targets: an upstream rule that merged cleanly would
//   otherwise style converted markup again, unnoticed.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import { cssRulesOf, isCssEntry } from "../../.claude/skills/sync-upstream/css-rules.mjs";

export const TAILWIND_CSS = "modules/ui/ui/tailwind.css";
export const OXLINTRC = ".oxlintrc.json";
export const REWRITES = ".claude/skills/sync-upstream/rewrites.json";

// A glob reduced to its folder: "modules/viewers/ui/**/*.tsx" → "modules/viewers/ui".
export function folderOf(glob) {
  const parts = path.posix.normalize(glob).split("/");
  const firstGlob = parts.findIndex((p) => /[*?{[]/.test(p));
  return (firstGlob < 0 ? parts : parts.slice(0, firstGlob)).join("/").replace(/\/$/, "");
}

// The folders of the `@source "<path>"` lines (not `@source not …`, not `inline(…)`), repository-relative.
export function sourceFolders(cssText, cssPath) {
  const out = [];
  postcss.parse(cssText).walkAtRules("source", (rule) => {
    const m = rule.params.trim().match(/^(["'])(.*)\1$/);
    if (m) out.push(folderOf(path.posix.join(path.posix.dirname(cssPath), m[2])));
  });
  return [...new Set(out)].sort();
}

// JSON with // and /* */ comments (Oxlint's config) → value.
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; ) {
    const rest = text.slice(i);
    const token = rest.match(/^"(?:[^"\\]|\\.)*"|^\/\/[^\n]*|^\/\*[\s\S]*?\*\//)?.[0];
    if (!token) out += text[i++];
    else {
      if (token[0] === '"') out += token;
      i += token.length;
    }
  }
  return JSON.parse(out);
}

// The folders whose override turns a shadcn/* rule on; `problems` for files globs that are not "<folder>/**".
export function lintFolders(config) {
  const folders = [], problems = [];
  for (const o of config.overrides ?? []) {
    const on = Object.entries(o.rules ?? {}).some(([name, level]) => name.startsWith("shadcn/") && [level].flat()[0] !== "off" && [level].flat()[0] !== 0);
    if (!on) continue;
    for (const f of [o.files].flat()) {
      if (!/^[^*?{[]+\/\*\*$/.test(f)) problems.push(`${OXLINTRC}: override files "${f}" is not "<folder>/**"`);
      folders.push(folderOf(f));
    }
  }
  return { folders: [...new Set(folders)].sort(), problems };
}

const inside = (file, folder) => file === folder || file.startsWith(`${folder}/`);

// CSS entries whose code targets lie outside every converted folder.
export function strayTargets(rewrites, folders) {
  return rewrites.filter(isCssEntry).flatMap((r) =>
    [r.to].flat().filter((to) => !/\.css$/.test(to) && !folders.some((f) => inside(to, f))).map((to) => `${REWRITES}: ${r.from} → ${to} is not in a converted folder (${folders.join(", ") || "none"})`),
  );
}

// Rules in [{ path, text }] using a converted class prefix, outside the entry's own CSS targets.
export function prefixViolations(sheets, rewrites) {
  const entries = rewrites.filter((r) => isCssEntry(r) && r.prefixes?.length);
  if (!entries.length) return [];
  const out = [];
  for (const { path: file, text } of sheets) {
    let rules;
    try {
      rules = cssRulesOf(text);
    } catch (e) {
      out.push(`${file}: not readable by postcss (${e.message})`);
      continue;
    }
    for (const e of entries) {
      if ([e.to].flat().includes(file)) continue;
      for (const rule of rules)
        for (const p of e.prefixes) {
          const hit = rule.classes.find((c) => c.startsWith(p));
          if (hit) out.push(`${file}: ${rule.key} uses .${hit}, converted to Tailwind (${e.from} → ${[e.to].flat().join(", ")})`);
        }
    }
  }
  return out;
}

// Every check on the checkout at `root`.
export function checkRepo(root = process.cwd()) {
  const read = (p) => readFileSync(path.join(root, p), "utf8");
  const sources = existsSync(path.join(root, TAILWIND_CSS)) ? sourceFolders(read(TAILWIND_CSS), TAILWIND_CSS) : [];
  const lint = lintFolders(parseJsonc(read(OXLINTRC)));
  const rewrites = JSON.parse(read(REWRITES)).rewrites;
  const problems = [...lint.problems];
  const missing = (a, b) => a.filter((f) => !b.includes(f));
  for (const f of missing(sources, lint.folders)) problems.push(`${f}: in @source of ${TAILWIND_CSS}, but no ${OXLINTRC} override turns the shadcn/* rules on for "${f}/**"`);
  for (const f of missing(lint.folders, sources)) problems.push(`${f}: linted as converted in ${OXLINTRC}, but not an @source of ${TAILWIND_CSS}`);
  problems.push(...strayTargets(rewrites, sources));
  const files = execFileSync("git", ["ls-files", "-z", "--", "*.css"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
  problems.push(...prefixViolations(files.filter((f) => existsSync(path.join(root, f))).map((f) => ({ path: f, text: read(f) })), rewrites));
  return { folders: sources, problems };
}
