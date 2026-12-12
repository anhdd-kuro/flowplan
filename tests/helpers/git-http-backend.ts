import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Git installs its HTTP helper in different locations on Linux and macOS.
const git = spawnSync("git", ["--exec-path"], { encoding: "utf8" });
export const hasGitHttpBackend = git.status === 0 && existsSync(join(git.stdout.trim(), "git-http-backend"));
