// What the editor may pick for a workflow (inbound addresses to it, the
// journals with their PIN state), and the inbox notice of a failed rule's
// task – pinned while their SQL moved to the query builder
// (modules/workflows/actions.ts, modules/workflows/automation-task.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-wf-drizzle-c-"));
const { run, one, id } = await import("../modules/platform/db");
const { reportTaskFailure } = await import("../modules/workflows/automation-task");
const S = await import("./helpers/workflow-setup");
const { act, get, owner, node, chain, workflow, wid, space } = S;

test("resources: addresses to this workflow in creation order, journals with their PIN state", async () => {
  const { pageId } = await workflow("Pick", chain(node("trigger.manual", { inputs: [] }, "Start")), owner, false);
  const later = id(),
    earlier = id();
  const address = "INSERT INTO inbound_addresses(id,workspace_id,page_id,label,token,secret,senders,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)";
  await run(address, later, wid, pageId, "Later", `tok-${later}`, "", '["a@x.test"]', owner.id, 2000);
  await run(address, earlier, wid, pageId, "Earlier", `tok-${earlier}`, "sig", "[]", owner.id, 1000);
  const open = (await act({ action: "page.create", workspaceId: wid, spaceId: space, title: "Open diary", kind: "journal" })).id as string;
  const locked = (await act({ action: "page.create", workspaceId: wid, spaceId: space, title: "Locked diary", kind: "journal" })).id as string;
  await run("INSERT INTO journal_settings(page_id,lock_hash) VALUES(?,?) ON CONFLICT(page_id) DO UPDATE SET lock_hash=excluded.lock_hash", locked, "hash");
  await run("INSERT INTO journal_settings(page_id,lock_hash) VALUES(?,NULL) ON CONFLICT(page_id) DO UPDATE SET lock_hash=NULL", open);
  const r = await get(`workflows/${pageId}/resources`);
  assert.deepEqual(r.addresses, [
    { id: earlier, label: "Earlier", signed: true, senders: [] },
    { id: later, label: "Later", signed: false, senders: ["a@x.test"] },
  ]);
  const journals = r.journals as { id: string; title: string; locked: boolean }[];
  assert.equal(journals.find((j) => j.id === locked)?.locked, true);
  assert.equal(journals.find((j) => j.id === open)?.locked, false);
});

test("a failed rule task lands in its creator's inbox as an automation notice", async () => {
  const { pageId } = await workflow("Notice", chain(node("trigger.manual", { inputs: [] }, "Start")), owner, false);
  const page = { id: pageId } as never;
  await reportTaskFailure(page, owner.id, new Error("x".repeat(600)));
  const n = await one<{ body: string; kind: string; row_id: string | null }>("SELECT body,kind,row_id FROM notifications WHERE user_id=? AND page_id=? AND kind='automation'", owner.id, pageId);
  assert.equal(n?.body.length, 500);
  assert.equal(n?.kind, "automation");
  assert.equal(n?.row_id, null);
});
