// The addresses of the webhook triggers of workflows (the receiving side
// is modules/workflows/inbound.ts): one address per trigger, made on first
// use and rotated on request; editors see the address and its signing
// secret. Cut out of inbound.ts so the workflow actions
// (modules/workflows/actions.ts) need not load the receiving side.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { all, audit, id, one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { workflowHooksTable } from "./db-schema/workflow-hooks";
import { appUrl } from "@/modules/platform/app-url";
import { openWorkflowHook, sealWorkflowHook, workflowHookTokenHash } from "@/modules/platform/sealed-values";
import type { Identity, Page } from "@/modules/shared/types";

export type HookRow = { id: string; page_id: string; node_id: string; token_hash: string; sealed: string; mode: string; created_at: number; rotated_at: number | null; last_used_at: number | null; last_error: string | null };

export const hookUrl = (token: string) => `${appUrl().replace(/\/$/, "")}/api/workflow-hooks/${token}`;
const newToken = () => randomBytes(32).toString("base64url");
const newSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;

/* ---------- Addresses ---------- */

// The address of a webhook trigger: made on first use, a new one on
// rotation (the old one stops working at once). Audit both.
export async function ensureHook(user: Identity, page: Page, nodeId: string, rotate = false) {
  // raw: whole hooks (SELECT *) are opened by openWorkflowHook (platform).
  const existing = await one<HookRow>("SELECT * FROM workflow_hooks WHERE page_id=? AND node_id=?", page.id, nodeId);
  if (existing && !rotate) return existing;
  const token = newToken(),
    secret = newSecret();
  const hookId = existing?.id ?? id();
  const now = Date.now();
  if (existing) {
    await orm
      .update(workflowHooksTable)
      .set({ token_hash: workflowHookTokenHash(token), sealed: sealWorkflowHook(hookId, { token, secret }), rotated_at: now, last_error: null })
      .where(eq(workflowHooksTable.id, hookId));
    await audit(user.id, "workflow.hook.rotated", page.id, nodeId);
  } else {
    const h = workflowHooksTable;
    await orm
      .insert(h)
      .values({ id: hookId, page_id: page.id, node_id: nodeId, token_hash: workflowHookTokenHash(token), sealed: sealWorkflowHook(hookId, { token, secret }), mode: "signed", created_at: now })
      .onConflictDoNothing({ target: [h.page_id, h.node_id] });
    await audit(user.id, "workflow.hook.created", page.id, nodeId);
  }
  return (await one<HookRow>("SELECT * FROM workflow_hooks WHERE page_id=? AND node_id=?", page.id, nodeId))!;
}
// What editors see of a page's addresses: the address and the signing
// secret (they set up the sender with it), when it was made and last used.
export async function hookViews(pageId: string) {
  // raw: whole hooks (SELECT *) are opened by openWorkflowHook (platform).
  const rows = await all<HookRow>("SELECT * FROM workflow_hooks WHERE page_id=? ORDER BY created_at", pageId);
  return rows.map((r) => {
    const open = openWorkflowHook(r);
    return { nodeId: r.node_id, url: open ? hookUrl(open.token) : null, secret: open?.secret ?? null, createdAt: r.created_at, rotatedAt: r.rotated_at, lastUsedAt: r.last_used_at, lastError: r.last_error };
  });
}

export const hookCommandSchema = z.object({ pageId: z.string().uuid(), nodeId: z.string().regex(/^n_[a-z0-9]{6,12}$/), rotate: z.boolean().default(false) });
