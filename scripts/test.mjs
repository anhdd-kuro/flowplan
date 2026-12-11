// `pnpm test`: the test files from the esbuild bundle (scripts/test-bundle.mjs)
// – about half the CPU time of running the sources through tsx, for a build
// of 10–20 s first.
//
//   pnpm test                          every tests/*.test.ts
//   pnpm test tests/a.test.ts …        these files
//   pnpm test --test-name-pattern=x    node --test flags pass through, as do TEST_FLAGS
//
// One or two files run through tsx at once: the build costs more than it
// saves there. So do the files the bundle leaves out, after the bundled ones.
// `pnpm run test:tsx` runs everything through tsx, as before the bundle.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BUNDLE_DIR, allTests, bundleTests, bundledPath } from "./test-bundle.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Below this many files the build is not worth its time.
const BUNDLE_FROM = 3;

const args = process.argv.slice(2);
const flags = [...(process.env.TEST_FLAGS || "").split(/\s+/).filter(Boolean), ...args.filter((arg) => arg.startsWith("-"))];
const named = args.filter((arg) => !arg.startsWith("-")).map((file) => relative(root, resolve(file)));
const missing = named.filter((file) => !existsSync(resolve(root, file)));
if (missing.length) {
  console.error(`test: no such file: ${missing.join(", ")}`);
  process.exit(1);
}
const tests = named.length ? named : allTests();

const TSX = ["--import", "tsx", "--import", "./tests/helpers/cleanup.mjs"];
// Stack traces and test locations name the sources, not the chunks.
const BUNDLE = ["--enable-source-maps", "--import", `./${BUNDLE_DIR}/preload.mjs`, "--import", `./${BUNDLE_DIR}/tests/helpers/cleanup.mjs`];

function run(loader, files) {
  if (!files.length) return 0;
  const result = spawnSync(process.execPath, [...loader, "--test", ...flags, ...files], { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  // Ended by a signal (Ctrl+C): a failure, not "no status".
  return result.status ?? 1;
}

if (tests.length < BUNDLE_FROM) process.exit(run(TSX, tests));

let bundle;
try {
  bundle = await bundleTests(tests);
} catch (error) {
  // esbuild has printed its errors.
  console.error(`test: the bundle could not be built (${error instanceof Error ? error.message.split("\n")[0] : error}). \`pnpm run test:tsx\` runs the sources without it.`);
  process.exit(1);
}
console.log(`test: bundled ${bundle.bundled.length} files in ${bundle.seconds.toFixed(1)} s${bundle.unbundled.length ? `, ${bundle.unbundled.length} run through tsx` : ""}`);
const bundledStatus = run(BUNDLE, bundle.bundled.map(bundledPath));
const tsxStatus = run(TSX, bundle.unbundled);
process.exit(bundledStatus || tsxStatus);
