#!/usr/bin/env node
// Points imports of names that moved to another file at their new home.
//
//   node .claude/skills/sync-upstream/redirect-imports.mjs [--repo DIR] [--map FILE] [--ts-from DIR] [--fork DIR] [--dry-run]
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
// An entry may carry `importers`: fork paths that alone are re-pointed
// (extension-insensitive; `[]` re-points none). Without it every importer
// is re-pointed, as before. A facade-preserving cut lists only the
// production importers its extraction re-pointed: the origin file keeps
// importing/re-exporting the names (it is skipped either way, being
// `from`), every other importer – tests included – keeps importing the
// facade, and no CHECK BY HAND note is raised for a skipped file.
// Not rewritten, but reported as CHECK BY HAND when the file mentions a
// moved name: namespace imports, re-exports, require(), import("…").Type,
// a destructuring with a rest element.
// Packages the fork replaced by a module of its own (redirects.json,
// "packages": `from` a package name, `to` the fork file): every module
// specifier of exactly that package – named, namespace, side effect,
// re-export, import(), import("…") types; found by the TypeScript parser,
// so strings and comments stay – is pointed at the fork file, so upstream's namespace import
// of @radix-ui/react-dropdown-menu reads like HEAD's import of
// modules/ui/ui/dropdown-menu.tsx. The fork file has only the part of the
// package's API the fork uses: a name the file takes from the package
// (named import, re-export, namespace member, import("…").X) that the fork
// file does not export is reported as PORT BY HAND – after the merge it
// would fail the typecheck with no hint where it came from.
// Not rewritten: the declarations themselves. An upstream edit inside a
// moved declaration conflicts in <from> (HEAD deleted it there) and is
// ported to <to> by hand.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { walk, withSourceFile } from "./ts-parse.mjs";

const argv = process.argv.slice(2);
const opt = (name, def) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : def);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(opt("--repo", process.cwd()));
const MAP = path.resolve(opt("--map", path.join(HERE, "redirects.json")));
const DRY = argv.includes("--dry-run");
const FORK = path.resolve(opt("--fork", REPO));
// The TypeScript parser (ts-parse.mjs): sync-upstream.mjs runs this copied
// into a scratch folder on trees without node_modules and names the fork.
const TS_DIRS = [HERE, process.cwd(), opt("--ts-from", null) && path.resolve(opt("--ts-from"))];

const strip = (f) => f.replace(/\.(tsx?|mjs|js)$/, "");
const nameOf = (s) => s.replace(/^type\s+/, "").split(/\s+as\s+|\s*:/)[0].trim();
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

// Module specifiers (the string literal, quotes included, as [start, end)
// and its value) of import and export declarations, import() calls and
// import("…") types – from the TypeScript parser, so a string or a comment
// that only looks like an import stays as it is – with the names each one
// takes: named imports and re-exports ("default" for a default import), the
// members a namespace import is used with (D.X in code, types and JSX) and
// import("…").X.
function moduleSpecifiers(file, text) {
  return withSourceFile(TS_DIRS, file, text, (source, { K }) => {
    const out = [];
    const namespaces = new Map(); // local name → its specifier's names
    const add = (lit, names = []) => lit?.kind === K.StringLiteral && out.push({ start: lit.getStart(), end: lit.end, value: lit.text, names });
    const elementNames = (list) => [...(list?.elements ?? [])].map((e) => (e.propertyName ?? e.name).text);
    walk(source, (n) => {
      if (n.kind === K.ImportDeclaration) {
        const clause = n.importClause;
        const bindings = clause?.namedBindings;
        const names = clause?.name ? ["default"] : [];
        if (bindings?.kind === K.NamedImports) names.push(...elementNames(bindings));
        add(n.moduleSpecifier, names);
        if (bindings?.kind === K.NamespaceImport) namespaces.set(bindings.name.text, names);
      } else if (n.kind === K.ExportDeclaration) {
        add(n.moduleSpecifier, n.exportClause?.kind === K.NamedExports ? elementNames(n.exportClause) : []);
      } else if (n.kind === K.CallExpression && n.expression.kind === K.ImportKeyword) add(n.arguments[0]);
      else if (n.kind === K.ImportType) {
        let q = n.qualifier;
        while (q?.kind === K.QualifiedName) q = q.left;
        add(n.argument?.literal, q ? [q.text] : []);
      }
    });
    if (namespaces.size)
      walk(source, (n) => {
        const [ns, member] =
          n.kind === K.PropertyAccessExpression ? [n.expression, n.name] : n.kind === K.QualifiedName ? [n.left, n.right] : [];
        if (ns?.kind === K.Identifier && namespaces.has(ns.text)) namespaces.get(ns.text).push(member.text);
      });
    return out;
  });
}

// The names a fork file exports, from the parser; null when it cannot say
// (no such file, `export *`). Read from the fork (--fork, by default the
// repository): sync-upstream.mjs runs this on upstream trees without it.
const exportCache = new Map();
export function exportsOf(to, root = FORK) {
  const file = path.resolve(root, to);
  if (exportCache.has(file)) return exportCache.get(file);
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    exportCache.set(file, null);
    return null;
  }
  const names = withSourceFile(TS_DIRS, file, text, (source, { K }) => {
    const out = new Set();
    for (const st of source.statements) {
      if (st.kind === K.ExportDeclaration) {
        if (st.moduleSpecifier && !st.exportClause) return null;
        for (const e of st.exportClause?.elements ?? []) out.add(e.name.text);
      } else if (st.kind === K.ExportAssignment) out.add("default");
      else if ([...(st.modifiers ?? [])].some((m) => m.kind === K.ExportKeyword)) {
        if ([...st.modifiers].some((m) => m.kind === K.DefaultKeyword)) out.add("default");
        else if (st.declarationList) for (const d of st.declarationList.declarations) d.name.kind === K.Identifier && out.add(d.name.text);
        else if (st.name) out.add(st.name.text);
      }
    }
    return out;
  });
  exportCache.set(file, names);
  return names;
}

// Imports of a replaced package, pointed at the fork file that replaces it.
// The fork file has only the part of the package's API the fork uses: names
// it does not export are reported as PORT BY HAND (the merge would type-check
// red otherwise).
export function redirectPackages(file, text, packages = [], exported = exportsOf) {
  const wanted = packages.filter(({ from, to }) => strip(file) !== strip(to) && text.includes(from));
  if (!wanted.length) return { text, notes: [] };
  const notes = [];
  let out = "";
  let last = 0;
  const used = new Map(); // package → Set of names taken from it
  for (const { start, end, value, names } of moduleSpecifiers(file, text)) {
    const pkg = wanted.find((p) => p.from === value);
    if (!pkg) continue;
    const q = text[start];
    out += text.slice(last, start) + q + specFor(file, strip(pkg.to)) + q;
    last = end;
    used.set(pkg, new Set([...(used.get(pkg) ?? []), ...names]));
  }
  for (const [{ from, to }, names] of used) {
    notes.push(`${file}: ${from} → ${to}`);
    const has = exported(to);
    const missing = has ? [...names].filter((n) => !has.has(n)).sort() : [];
    if (missing.length) notes.push(`${file}: PORT BY HAND – ${missing.join(", ")} from ${from}: ${to} does not export ${missing.length > 1 ? "them" : "it"}`);
  }
  return { text: last ? out + text.slice(last) : text, notes };
}

// Compile once per tree. Look up only paths mentioned by this file, including
// possible next hops. Preserve map order: one split may feed a later one.
export function compileRedirects(redirects, packages = []) {
  const bySource = new Map();
  const rules = redirects.map(({ from, to, names, importers }, index) => {
    if (importers !== undefined && (!Array.isArray(importers) || importers.some((i) => typeof i !== "string")))
      throw new Error(`redirects.json: importers of ${from} → ${to} must be an array of fork paths`);
    const fromStem = strip(from), toStem = strip(to);
    if (!bySource.has(fromStem)) bySource.set(fromStem, []);
    bySource.get(fromStem).push(index);
    const re = new RegExp(
      `(^[ \\t]*)(import\\s+(?:type\\s+)?\\{|(?:const|let)\\s*\\{)([^}]*)(\\}\\s*(?:from\\s*|=\\s*await\\s+import\\s*\\(\\s*))(["'])([^"'\\n]*${esc(path.posix.basename(fromStem))}(?:\\.[a-z]+)?)\\5(\\s*\\)?;?)`,
      "gm",
    );
    const any = new RegExp(`(["'])([^"'\\n]*${esc(path.posix.basename(fromStem))}(?:\\.[a-z]+)?)\\1`, "g");
    return { from, to, fromStem, toStem, names, moved: new Set(names), allowed: importers && new Set(importers.map(strip)), re, any };
  });
  return (file, text) => {
    const swapped = redirectPackages(file, text, packages);
    const pending = new Set();
    const selected = new Set();
    const self = strip(file);
    for (const m of swapped.text.matchAll(/["']([.@][^"'\n]*)(?=["'])/g)) {
      const spec = target(file, m[1]);
      if (spec) pending.add(strip(spec));
    }
    for (const stem of pending) {
      if (stem === self) continue;
      for (const i of bySource.get(stem) ?? []) {
        const rule = rules[i];
        if (rule.toStem === self || (rule.allowed && !rule.allowed.has(self))) continue;
        selected.add(i);
        pending.add(rule.toStem);
      }
    }
    let out = swapped.text;
    for (const i of [...selected].sort((a, b) => a - b)) {
      out = applyRule(file, out, rules[i], swapped.notes);
    }
    return { text: out, notes: swapped.notes };
  };
}

export function redirect(file, text, redirects, packages = []) {
  return compileRedirects(redirects, packages)(file, text);
}

function applyRule(file, out, { fromStem, toStem, to, names, moved, re, any }, notes) {
  out = out.replace(re, (whole, indent, open, list, close, q, spec, tail) => {
    if (strip(target(file, spec) ?? "") !== fromStem) return whole;
    const parts = list.split(",").map((s) => s.trim()).filter(Boolean);
    const go = parts.filter((p) => moved.has(nameOf(p)));
    if (!go.length || /\.\.\./.test(list)) return whole;
    const stay = parts.filter((p) => !moved.has(nameOf(p)));
    const multi = list.includes("\n");
    const inner = multi ? (list.match(/\n([ \t]*)\S/)?.[1] ?? `${indent}  `) : "";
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
    const next = build(go, specFor(file, toStem) + (spec.match(/\.(tsx?|mjs|js)$/)?.[0] ?? ""));
    return stay.length ? `${build(stay, spec)}\n${next}` : next;
  });
  // Forms left as they are (namespace imports, re-exports, require(),
  // import("…").Type, a rest element): named for a look by hand when the
  // file also mentions a moved name.
  const handled = [];
  for (const m of out.matchAll(re)) if (!/\.\.\./.test(m[3])) handled.push([m.index, m.index + m[0].length]);
  for (const m of out.matchAll(any)) {
    if (strip(target(file, m[2]) ?? "") !== fromStem || handled.some(([a, b]) => m.index >= a && m.index < b)) continue;
    const used = names.filter((n) => new RegExp(`\\b${esc(n)}\\b`).test(out));
    if (used.length) notes.push(`${file}: CHECK BY HAND – ${m[2]} is referenced in a form that is not rewritten, and ${used.join(", ")} moved to ${to}`);
    break;
  }
  return out;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.chdir(REPO);
  const { redirects, packages = [] } = JSON.parse(readFileSync(MAP, "utf8"));
  const files = execFileSync("git", ["ls-files", "-z", "--", "*.ts", "*.tsx", "*.mjs", "*.js"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter(Boolean)
    // tests/redirect-imports.test.ts and tests/no-radix.test.ts: their fixtures are such import lines.
    .filter((f) => !/(^|\/)node_modules\/|^tests\/fixtures\/|^tests\/(redirect-imports|no-radix)\.test\.ts$/.test(f));
  const redirectFile = compileRedirects(redirects, packages);
  let changed = 0;
  for (const f of files) {
    let text;
    try {
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    const r = redirectFile(f, text);
    for (const n of r.notes) console.log(`  ${n}`);
    if (r.text === text) continue;
    changed++;
    if (!DRY) writeFileSync(f, r.text);
  }
  console.log(`redirect-imports: ${changed} file(s)${DRY ? " (dry run)" : ""}`);
}
