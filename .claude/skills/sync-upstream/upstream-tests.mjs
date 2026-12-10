#!/usr/bin/env node
// Upstream's tests as the measure of a sync: every upstream file under tests/
// stays as upstream wrote it (after move.mjs and redirect-imports.mjs), or the
// fork's difference is recorded in rewrites.json (an entry whose `from` is the
// test file, `note` saying why). Then an upstream test that the merge brings
// fails when the fork did not port the code change it tests.
//
//   node .claude/skills/sync-upstream/upstream-tests.mjs [--write] [--from <sha>]
//
// --write rebuilds upstream-tests.json: the git blob of each file under tests/
// in the moved tree of the last `Upstream-Reviewed:` sha (--from to override).
// Run it after every upstream merge. Without --write it prints the report of
// check() against the committed upstream-tests.json; tests/upstream-tests.test.ts
// fails on every problem it lists.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
export const LEDGER = path.join(HERE, "upstream-tests.json");
const git = (args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }).trim();

// The id git gives a file's content.
export const blobOf = (buf) => createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");

// The sha of the last upstream merge, or null when the history does not have it (a shallow clone).
export function lastReviewed() {
  try {
    return git(["log", "-1", "--grep=^Upstream-Reviewed:", "--format=%B", "HEAD"]).match(/^Upstream-Reviewed:\s*([0-9a-f]{40})\s*$/m)?.[1] ?? null;
  } catch {
    return null;
  }
}

// ledger: { files: { path: blob } }; rewrites: rewrites.json's entries; read(path) → Buffer, or null when the fork has no such file.
// → { same, recorded, problems: [{ file, kind, text }] }
export function check(ledger, rewrites, read) {
  const why = new Map();
  for (const r of rewrites) if (r.from?.startsWith("tests/")) why.set(r.from, r);
  const out = { same: 0, recorded: 0, problems: [] };
  for (const [file, blob] of Object.entries(ledger.files)) {
    const buf = read(file);
    const record = why.get(file);
    if (buf && blobOf(buf) === blob) {
      if (record) out.problems.push({ file, kind: "stale", text: "is upstream's again: remove its rewrites.json entry" });
      else out.same++;
    } else if (record) out.recorded++;
    else out.problems.push({ file, kind: buf ? "changed" : "deleted", text: buf ? "differs from upstream's and rewrites.json does not say why: restore upstream's version or record it" : "upstream has it, the fork deleted it, and rewrites.json does not say why: restore it or record it" });
  }
  return out;
}

export function readLedger() {
  return JSON.parse(readFileSync(LEDGER, "utf8"));
}

export function readRewrites() {
  return JSON.parse(readFileSync(path.join(HERE, "rewrites.json"), "utf8")).rewrites;
}

export function readFork(file) {
  try {
    return readFileSync(path.join(ROOT, file));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

async function write(from) {
  const { closeScratch, movedCommit, openScratch } = await import("./moved-tree.mjs");
  const scratch = openScratch();
  try {
    const { sha } = movedCommit(from, "reviewed", scratch);
    const files = {};
    for (const line of git(["ls-tree", "-r", "-z", sha, "--", "tests"]).split("\0").filter(Boolean)) {
      const [meta, file] = line.split("\t");
      const [mode, type, blob] = meta.split(" ");
      if (type === "blob" && mode !== "120000") files[file] = blob;
    }
    const ledger = {
      $comment: "Written by upstream-tests.mjs --write after each upstream merge: the git blob of every upstream file under tests/, in the fork's layout (move.mjs, redirect-imports.mjs), at `reviewed`. tests/upstream-tests.test.ts fails on a fork file that differs from it without an entry in rewrites.json.",
      reviewed: from,
      files,
    };
    writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 2)}\n`);
    return ledger;
  } finally {
    closeScratch(scratch);
  }
}

const MAIN = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (MAIN) {
  const argv = process.argv.slice(2);
  const from = argv.includes("--from") ? git(["rev-parse", argv[argv.indexOf("--from") + 1]]) : lastReviewed();
  if (!from) {
    console.error("upstream-tests: no Upstream-Reviewed: trailer in the log of HEAD: pass --from");
    process.exit(1);
  }
  const ledger = argv.includes("--write") ? await write(from) : readLedger();
  if (ledger.reviewed !== from) console.log(`upstream-tests: upstream-tests.json is of ${ledger.reviewed.slice(0, 8)}, the last upstream merge is ${from.slice(0, 8)}: run with --write`);
  const r = check(ledger, readRewrites(), readFork);
  console.log(`upstream-tests: ${Object.keys(ledger.files).length} upstream files under tests/ · same ${r.same} · recorded ${r.recorded} · problems ${r.problems.length}`);
  for (const p of r.problems) console.log(`  ${p.kind.padEnd(8)}${p.file} ${p.text}`);
  process.exit(r.problems.length || ledger.reviewed !== from ? 1 : 0);
}
