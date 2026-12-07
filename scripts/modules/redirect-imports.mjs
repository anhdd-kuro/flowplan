#!/usr/bin/env node
// Points imports of names that moved to another file at their new home.
//
//   node scripts/modules/redirect-imports.mjs [--repo DIR] [--map FILE] [--dry-run]
//
// modules.json moves whole files: lib/x.ts → modules/<module>/x.ts. When a
// fork commit later moves some exports of a file into another file (a knot
// cut, docs/refactor-plan.md 4a), the map cannot say so. redirects.json
// lists, per such split, the file the names left, the file they now live
// in and the names. sync-upstream.mjs runs this after move.mjs on the moved
// merge base and the moved upstream tip, so their import lines look like
// HEAD's: an upstream edit elsewhere in a caller merges cleanly, and a new
// upstream caller imports from the new file.
//
// Rewritten: `import { … } from "<from>"` (also `import type`) and
// `const { … } = await import("<from>")`. A statement naming moved and
// staying names becomes two, the moved names on the next line; a remaining
// import of only `type X` names becomes `import type { X }`. Files under
// modules/ and app/ get an @/ specifier, others a relative one.
// Not rewritten: the declarations themselves. An upstream edit inside a
// moved declaration conflicts in <from> (HEAD deleted it there) and is
// ported to <to> by hand.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import path from "node:path";

const argv = process.argv.slice(2);
const opt = (name, def) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : def);
const HERE = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(opt("--repo", process.cwd()));
const MAP = opt("--map", path.join(HERE, "redirects.json"));
const DRY = argv.includes("--dry-run");

const strip = (f) => f.replace(/\.(tsx?|mjs|js)$/, "");
const nameOf = (s) => s.replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// The file a specifier names, relative to the repo (no extension), or null.
function target(file, spec) {
  if (spec.startsWith("@/")) return spec.slice(2);
  if (spec.startsWith(".")) return path.posix.join(path.posix.dirname(file), spec);
  return null;
}
function specFor(file, to) {
  if (/^(modules|app)\//.test(file)) return `@/${to}`;
  const r = path.posix.relative(path.posix.dirname(file), to);
  return r.startsWith(".") ? r : `./${r}`;
}

export function redirect(file, text, redirects) {
  let out = text;
  const notes = [];
  for (const { from, to, names } of redirects) {
    const moved = new Set(names);
    const fromStem = strip(from), toStem = strip(to);
    if (strip(file) === fromStem || !out.includes(path.posix.basename(fromStem))) continue;
    const re = new RegExp(
      `(^[ \\t]*)(import\\s+(?:type\\s+)?\\{|(?:const|let)\\s*\\{)([^}]*)(\\}\\s*(?:from\\s*|=\\s*await\\s+import\\s*\\(\\s*))(["'])([^"'\\n]*${esc(path.posix.basename(fromStem))}(?:\\.[a-z]+)?)\\5(\\s*\\)?;?)`,
      "gm",
    );
    out = out.replace(re, (whole, indent, open, list, close, q, spec, tail) => {
      if (strip(target(file, spec) ?? "") !== fromStem) return whole;
      const parts = list.split(",").map((s) => s.trim()).filter(Boolean);
      const go = parts.filter((p) => moved.has(nameOf(p)));
      if (!go.length) return whole;
      const stay = parts.filter((p) => !moved.has(nameOf(p)));
      const multi = list.includes("\n");
      const inner = multi ? list.match(/\n([ \t]*)\S/)[1] : "";
      const build = (group, sp) => {
        let o = open, g = group;
        if (/^import\s+\{$/.test(open) && g.every((n) => /^type\s/.test(n))) {
          o = "import type {";
          g = g.map((n) => n.replace(/^type\s+/, ""));
        }
        const body = multi ? `\n${g.map((n) => `${inner}${n},`).join("\n")}\n${indent}` : ` ${g.join(", ")} `;
        return `${indent}${o}${body}${close}${q}${sp}${q}${tail}`;
      };
      notes.push(`${file}: ${go.map(nameOf).join(", ")} → ${to}`);
      const next = build(go, specFor(file, toStem));
      return stay.length ? `${build(stay, spec)}\n${next}` : next;
    });
  }
  return { text: out, notes };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.chdir(REPO);
  const { redirects } = JSON.parse(readFileSync(MAP, "utf8"));
  const files = execFileSync("git", ["ls-files", "-z", "--", "*.ts", "*.tsx", "*.mjs", "*.js"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter(Boolean)
    .filter((f) => !/(^|\/)node_modules\/|^tests\/fixtures\//.test(f));
  let changed = 0;
  for (const f of files) {
    let text;
    try {
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    const r = redirect(f, text, redirects);
    if (r.text === text) continue;
    changed++;
    for (const n of r.notes) console.log(`  ${n}`);
    if (!DRY) writeFileSync(f, r.text);
  }
  console.log(`redirect-imports: ${changed} file(s)${DRY ? " (dry run)" : ""}`);
}
