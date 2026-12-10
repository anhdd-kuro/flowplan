// modules/platform/orm.ts reaches half the app through the database driver
// (db.ts → relation-sync → permissions …). A module on that cycle that uses
// `orm` while it loads (a statement prepared at module scope) throws
// "Cannot access 'orm' before initialization" whenever an entry imports
// orm.ts before db.ts; prepared() builds them on first use instead. Each
// entry loads in a process of its own, like a route of the server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const ENTRIES = [
  "modules/platform/orm.ts",
  "modules/instance/instance-settings.ts",
  "app/sitemap.ts",
  "app/llms.txt/route.ts",
  "app/api/print/[token]/handler.ts",
];

for (const entry of ENTRIES)
  test(`${entry} loads on its own`, () => {
    const dir = mkdtempSync(join(tmpdir(), "flowplan-orm-import-cycle-"));
    try {
      const env: NodeJS.ProcessEnv = { ...process.env, FLOWPLAN_DATA_DIR: dir };
      delete env.DATABASE_URL;
      const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", "await import(process.argv[1])", join(root, entry)], {
        cwd: root,
        env,
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
