// Registers what a record's write paths hand to the features above databases
// (modules/databases/record-hooks.ts). Loaded by modules/api/data-steps.ts
// (the serving process, the tests and the scripts) and by the worker thread
// (modules/api/workers/job-worker.ts, which never loads the data steps).
import { registerRecordHooks } from "@/modules/databases/record-hooks";
import { rowChanged, rowCreated } from "@/modules/workflows/automations";
import { reindexRowTasks } from "@/modules/tasks/doc-tasks";
import { trashPageTree } from "@/modules/documents/page-trash-tree";
import { applyMovePlan, moveForeignMeta } from "@/modules/documents/meta-scope-server";
import { applyPortableMeta } from "@/modules/documents/page-properties-server";

registerRecordHooks({ rowChanged, rowCreated, reindexRowTasks, trashPageTree, moveForeignMeta, applyMovePlan, applyPortableMeta });
