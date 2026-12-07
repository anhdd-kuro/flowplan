// How a worker thread of modules/platform/worker-pool.ts starts: registered
// with modules/platform/job-worker-registry.ts when this file loads. Turbopack
// bundles the entry (and what it imports) as a worker chunk of its own only
// from the literal `new Worker(new URL(…, import.meta.url), { … })` with an
// options object it can read: with the options passed on as one unknown
// value it cannot rule out `eval` and copies the .ts file as a plain asset,
// which the standalone server cannot run. So the options are spelled out
// here, key by key (JobWorkerOptions names them). Under tsx (tests, scripts)
// the TypeScript file runs as it is. Loaded by every entry point that sends
// jobs (docs/architecture/modules.md, "Worker jobs").
import { Worker } from "node:worker_threads";
import { registerJobWorker } from "@/modules/platform/job-worker-registry";

registerJobWorker(({ env, workerData, name }) => new Worker(new URL("./workers/job-worker.ts", import.meta.url), { env, workerData, name }));
