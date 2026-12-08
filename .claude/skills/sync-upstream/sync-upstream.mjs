#!/usr/bin/env node
// Merges an upstream ref whose sources still live in lib/ and components/
// into this tree, where they live in modules/.
//
//   node .claude/skills/sync-upstream/sync-upstream.mjs [--ref upstream/main] [--dry-run]
//
// A plain `git merge` conflicts on every changed import line and on every
// new upstream file. Instead the same deterministic move (move.mjs with
// modules.json) is applied to both the merge base and the upstream tip in
// scratch worktrees; the three-way merge of HEAD against those two moved
// trees then only conflicts where both sides changed the same content.
//
// Exports the fork moved from one file into another (redirects.json) are
// then re-pointed in both moved trees by redirect-imports.mjs, so callers'
// import lines match HEAD as well.
//
// Before merging (also with --dry-run) it prints the port list
// (port-list.mjs): what upstream changed in code the fork moved, split or
// rewrote. After a real merge the local branch upstream-moved gets a commit
// whose tree is the moved upstream tip.
//
// Before running: add every new upstream file under lib/ or components/
// (top level), and every app/*.css that lib/ or components/ import, to
// modules.json – the script lists the missing ones and stops.
// Result: one merge commit with parents HEAD and the upstream ref,
// fast-forwarded onto the current branch. With conflicts nothing is changed;
// the conflicted paths are printed.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { portList, render } from "./port-list.mjs";
import { compareWarnings } from "./move.mjs";

const argv = process.argv.slice(2);
const dry = argv.includes("--dry-run");
const ref = argv.includes("--ref") ? argv[argv.indexOf("--ref") + 1] : "upstream/main";
const HERE = path.dirname(new URL(import.meta.url).pathname);
const git = (args, opts = {}) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, ...opts }).trim();
const die = (msg) => {
  console.error(`sync-upstream: ${msg}`);
  process.exit(1);
};

if (git(["status", "--porcelain", "--untracked-files=no"])) die("the working tree has uncommitted changes");
const tip = git(["rev-parse", ref]);
const base = git(["merge-base", "HEAD", tip]);
if (base === tip) {
  console.log(`sync-upstream: ${ref} is already merged`);
  process.exit(0);
}

const assigned = JSON.parse(readFileSync(path.join(HERE, "modules.json"), "utf8"));
const sources = (rev) => git(["ls-tree", "-r", "--name-only", rev, "--", "lib", "components"]).split("\n").filter(Boolean);
// app/*.css that lib/ or components/ import is a component's style sheet: it moves with the component.
let cssImports = "";
try {
  cssImports = git(["grep", "-hoE", `import[[:space:]]+["'][^"']*app/[^"'/]+\\.css["']`, tip, "--", "lib", "components"]);
} catch {} // no match
const css = [...new Set([...cssImports.matchAll(/\bapp\/[^"'/]+\.css/g)].map((m) => m[0]))];
const missing = [...sources(tip).filter((f) => f.split("/").length === 2), ...css].filter((f) => !assigned[f]);
if (missing.length) die(`add these upstream files to .claude/skills/sync-upstream/modules.json first:\n  ${missing.join("\n  ")}`);

// What to port by hand (port-list.mjs): the counts and every item the merge does not carry.
try {
  console.log(render(portList({ from: base, to: tip }), { skipAuto: true }));
} catch (e) {
  console.error(`sync-upstream: the port list failed: ${e.message}`);
}

const scratch = mkdtempSync(path.join(tmpdir(), "flowplan-sync-"));
const tool = path.join(scratch, "move.mjs");
copyFileSync(path.join(HERE, "move.mjs"), tool);
// The parser both tools import (ts-parse.mjs) sits next to them.
copyFileSync(path.join(HERE, "ts-parse.mjs"), path.join(scratch, "ts-parse.mjs"));
const redirectTool = path.join(scratch, "redirect-imports.mjs");
const redirects = path.join(scratch, "redirects.json");
copyFileSync(path.join(HERE, "redirect-imports.mjs"), redirectTool);
copyFileSync(path.join(HERE, "redirects.json"), redirects);
const worktrees = [];
// The fork itself: its typescript for the parser, its files the redirects point at.
const fork = path.resolve(HERE, "../../..");
const moverOut = {}; // name → stdout of move.mjs (its warnings)
// The move of one revision, as a commit in a scratch worktree.
const moved = (rev, name) => {
  const dir = path.join(scratch, name);
  git(["worktree", "add", "--detach", dir, rev]);
  worktrees.push(dir);
  // The tool refuses map entries for files a tree does not have (app/: the CSS modules.json names).
  const tracked = new Set([...sources(rev), ...git(["ls-tree", "--name-only", rev, "--", "app/"]).split("\n")]);
  const map = path.join(scratch, `${name}.json`);
  writeFileSync(map, JSON.stringify(Object.fromEntries(Object.entries(assigned).filter(([f]) => tracked.has(f)))));
  try {
    // The copied tool loads typescript (its comment parser) from the fork.
    moverOut[name] = execFileSync("node", [tool, "--repo", dir, "--map", map, "--all", "--ts-from", fork], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    die(`move.mjs failed on ${rev}:\n${e.stdout ?? ""}${e.stderr ?? ""}`);
  }
  const redirected = execFileSync("node", [redirectTool, "--repo", dir, "--map", redirects, "--ts-from", fork, "--fork", fork], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 });
  console.log(`sync-upstream: ${name}: ${redirected.trim().split("\n").pop()}`);
  for (const line of redirected.split("\n")) if (/(CHECK|PORT) BY HAND/.test(line)) console.log(`sync-upstream: ${name}:${line}`);
  git(["add", "-A"], { cwd: dir });
  git(["-c", "user.name=sync", "-c", "user.email=sync@invalid", "commit", "--no-verify", "-q", "-m", `moved ${rev}`], { cwd: dir });
  return git(["rev-parse", "HEAD"], { cwd: dir });
};

let code = 0;
try {
  const movedBase = moved(base, "base");
  const movedTip = moved(tip, "tip");
  // Paths the mover left as is (globs, split folders): those new at the tip are this sync's to check.
  for (const line of compareWarnings(moverOut.base, moverOut.tip)) console.log(`sync-upstream: ${line}`);
  let out;
  try {
    out = git(["merge-tree", "--write-tree", "--name-only", `--merge-base=${movedBase}`, "HEAD", movedTip]);
  } catch (e) {
    console.error(`sync-upstream: conflicts – nothing was changed.\n${e.stdout}`);
    console.error(`Resolve them by hand in a worktree (the commits stay in the object store until gc):\n  git merge-tree --write-tree --merge-base=${movedBase} HEAD ${movedTip}\n  moved base ${movedBase}\n  moved tip  ${movedTip}`);
    code = 1;
    out = null;
  }
  if (out) {
    const tree = out.split("\n")[0];
    const count = git(["rev-list", "--count", `${base}..${tip}`]);
    console.log(`sync-upstream: ${count} upstream commits (${base.slice(0, 8)}..${tip.slice(0, 8)}) merge without conflicts`);
    if (!dry) {
      const message = `Merge ${ref} (${tip.slice(0, 8)}) into the modules layout\n\n${count} upstream commits, moved with .claude/skills/sync-upstream/move.mjs\nbefore the three-way merge (.claude/skills/sync-upstream/sync-upstream.mjs).\n\nUpstream-Reviewed: ${tip}\n\nCo-Authored-By: anhdd-kuro <13819766+anhdd-kuro@users.noreply.github.com>\nCo-Authored-By: Claude <noreply@anthropic.com>`;
      const commit = git(["commit-tree", tree, "-p", "HEAD", "-p", tip, "-m", message]);
      git(["merge", "--ff-only", commit]);
      console.log(`sync-upstream: ${commit.slice(0, 8)} – run pnpm install and the checks now`);
      // Mirror branch: one commit per sync with the moved upstream tip as its tree (the moved base first, on the first sync),
      // so `git diff upstream-moved~1 upstream-moved -- modules/<m>` shows upstream's change in fork paths.
      const mirror = (rev, tree, parent) => git(["commit-tree", `${tree}^{tree}`, ...(parent ? ["-p", parent] : []), "-m", `moved ${rev}`]);
      let previous = "";
      try {
        previous = git(["rev-parse", "--verify", "-q", "refs/heads/upstream-moved"]);
      } catch {} // first sync
      git(["update-ref", "refs/heads/upstream-moved", mirror(tip, movedTip, previous || mirror(base, movedBase, ""))]);
      console.log(`sync-upstream: upstream-moved → moved ${tip.slice(0, 8)}`);
    }
  }
} finally {
  for (const dir of worktrees) {
    try {
      git(["worktree", "remove", "--force", dir]);
    } catch {}
  }
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(code);
