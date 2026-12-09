#!/usr/bin/env node
// Who runs SQL on a table that scripts/modules/table-owners.json gives to a
// module, outside that module (tests/table-owners.test.ts):
//
//   node scripts/modules/table-users.mjs [root]    every such user, blocking or not
//
// A table may leave platform only if converting any other module to the
// query builder later never needs a new import of the owner's db-schema
// that goes up a layer or to a same-layer peer. So every SQL use outside the
// owner blocks, except:
//   - a use in a strictly higher layer than the owner's (app/ is above all):
//     its import goes down, which the layers allow;
//   - the files whose SQL stays raw by policy (RAW below): migrations, the
//     one-time data steps, the database drivers and the generated schema;
//   - what is not SQL: comments, and string or template literals without a
//     statement keyword, such as the table-name registries of account
//     deletion, account merge and workspace cleanup, which build their SQL
//     from the name at run time (`DELETE FROM ${table} …`) and stay raw.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLayers, moduleOf } from "./boundaries.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

// SQL that stays raw whatever is converted, so it never imports a schema.
export const RAW = {
  "modules/platform/db.ts": "migrate(): CREATE/ALTER and the triggers, written once per schema version",
  "modules/api/data-steps.ts": "one-time data steps of the migrations, raw on both databases",
  "modules/platform/db-driver/": "the drivers and the translated PostgreSQL schema",
};
// A path ending in / is a folder; modules/*/db-schema/ is the generated schema.
const isRaw = (file) => file.includes("/db-schema/") || Object.keys(RAW).some((p) => (p.endsWith("/") ? file.startsWith(p) : file === p));

// A statement keyword, in any case: a literal with one of these and the
// table's name as a whole word is SQL on that table.
const SQL_KEYWORD = /\b(select|insert|update|delete|from|join|into|where|upsert|returning)\b/i;

// The text of every string and template literal of a source, with comments
// and regular expressions skipped (the scanner of mask() in boundaries.mjs).
// A template is one literal, its ${…} replaced by a space; a template nested
// in a ${…} is a literal of its own.
export function literals(src) {
  const out = [];
  const n = src.length;
  const open = []; // templates being read: { text, at, depth }
  let depth = 0;
  let last = "";
  let i = 0;
  const template = () => {
    const t = open[open.length - 1];
    const start = i;
    while (i < n) {
      const c = src[i];
      if (c === "\\") i += 2;
      else if (c === "`") {
        t.text += src.slice(start, i);
        open.pop();
        out.push({ text: t.text, at: t.at });
        i++;
        last = "`";
        return;
      } else if (c === "$" && src[i + 1] === "{") {
        t.text += `${src.slice(start, i)} `;
        i += 2;
        t.depth = depth;
        depth = 0;
        last = "{";
        return;
      } else i++;
    }
    t.text += src.slice(start, n);
    open.pop();
    out.push({ text: t.text, at: t.at });
  };
  while (i < n) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      const e = src.indexOf("\n", i);
      i = e < 0 ? n : e;
    } else if (c === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i + 2);
      i = e < 0 ? n : e + 2;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out.push({ text: src.slice(i + 1, Math.min(j, n)), at: i });
      i = j + 1;
      last = c;
    } else if (c === "`") {
      open.push({ text: "", at: i, depth: 0 });
      i++;
      template();
    } else if (c === "/" && (last === "" || "(,=:[!&|?{};+-*%<>~^".includes(last) || /\b(return|typeof|case|do|else|in|of|void|yield|await|delete|throw|new)$/.test(src.slice(Math.max(0, i - 8), i).trimEnd()))) {
      let j = i + 1;
      let cls = false;
      while (j < n && src[j] !== "\n") {
        if (src[j] === "\\") j += 2;
        else {
          if (src[j] === "[") cls = true;
          else if (src[j] === "]") cls = false;
          else if (src[j] === "/" && !cls) break;
          j++;
        }
      }
      i = j + 1;
      last = "/";
    } else {
      if (c === "{") depth++;
      else if (c === "}") {
        const t = open[open.length - 1];
        if (depth === 0 && t) {
          depth = t.depth;
          i++;
          template();
          continue;
        }
        depth--;
      }
      if (!/\s/.test(c)) last = c;
      i++;
    }
  }
  return out;
}

// Whether a literal is SQL that names the table. SQL identifiers without
// quotes are case-insensitive, so the name is too.
export const isSqlOn = (text, table) => SQL_KEYWORD.test(text) && new RegExp(`(?<!\\w)${table}(?!\\w)`, "i").test(text);

function walk(root, rel, out) {
  let entries;
  try {
    entries = readdirSync(path.join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = `${rel}/${e.name}`;
    if (e.isDirectory()) walk(root, p, out);
    else if (CODE.test(e.name)) out.push(p);
  }
}

// Every SQL use of an owned table outside its owner:
// { table, owner, ownerLayer, file, line, module, layer, blocking, reason }.
export function tableUsers(root = ROOT) {
  const { owners } = JSON.parse(readFileSync(path.join(root, "scripts/modules/table-owners.json"), "utf8"));
  const layers = loadLayers(path.join(root, "scripts/modules/layers.json"));
  const rank = (m) => (m === "app" ? layers.names.length : layers.rankOf(m));
  const layerName = (m) => (m === "app" ? "app" : layers.names[layers.rankOf(m)]);
  const files = [];
  walk(root, "modules", files);
  walk(root, "app", files);
  for (const f of ["proxy.ts", "instrumentation.ts"]) files.push(f);
  const found = [];
  for (const file of files) {
    let src;
    try {
      src = readFileSync(path.join(root, file), "utf8");
    } catch {
      continue;
    }
    const module = moduleOf(file);
    const lits = literals(src);
    const lower = src.toLowerCase();
    for (const [table, owner] of Object.entries(owners)) {
      if (module === owner || !lower.includes(table)) continue;
      for (const lit of lits) {
        if (!isSqlOn(lit.text, table)) continue;
        const line = src.slice(0, lit.at).split("\n").length;
        const raw = isRaw(file);
        const higher = rank(module) > rank(owner);
        found.push({
          table,
          owner,
          ownerLayer: layerName(owner),
          file,
          line,
          module,
          layer: layerName(module),
          blocking: !raw && !higher,
          reason: raw ? "raw by policy" : higher ? "higher layer: imports down" : rank(module) === rank(owner) ? "same layer: a peer import" : "lower layer: an upward import",
        });
      }
    }
  }
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const users = tableUsers(process.argv[2] ? path.resolve(process.argv[2]) : ROOT);
  for (const u of users) console.log(`${u.blocking ? "BLOCKS" : "ok    "}  ${u.table} (${u.owner}, ${u.ownerLayer})  ${u.file}:${u.line}  ${u.module} (${u.layer}): ${u.reason}`);
  if (!users.length) console.log("no SQL use of an owned table outside its owner");
}
