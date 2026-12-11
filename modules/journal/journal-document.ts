import * as Y from "yjs";
import { Fragment, Node as PMNode } from "@tiptap/pm/model";
import { updateYFragment, yDocToProsemirrorJSON } from "y-prosemirror";
import { eq } from "drizzle-orm";
import { nowText } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { documentSchema } from "@/modules/document-model/document-schema";
import { htmlState, stateHtml } from "@/modules/document-model/document-server";
import { documentChanged } from "@/modules/document-model/document-live";
import { placeBlocks, type BlockPlace } from "./journal-place";
import { statusAttrs, taskStatusOf } from "@/modules/document-model/task-status";

// One schema instance: nodes of different instances cannot be combined.
let cachedSchema: Awaited<ReturnType<typeof documentSchema>> | undefined;
export const journalDocumentSchema = () => (cachedSchema ??= documentSchema());

// A task without anything in it (nor in its subtasks): not carried over.
const emptyTask = (task: PMNode) => {
  if (task.textContent.trim()) return false;
  let atom = false;
  task.descendants((node) => {
    if (node.isAtom && node.type.name !== "hardBreak") atom = true;
    return !atom;
  });
  return !atom;
};
// Open tasks – unchecked: also in progress, deferred and with another
// Obsidian symbol, not done or cancelled (modules/document-model/task-status.ts); nested
// tasks travel with their parent task. Empty tasks stay where they are.
export function openTasks(doc: PMNode) {
  const tasks: PMNode[] = [];
  doc.descendants((node) => {
    if (node.type.name !== "taskItem") return true;
    if (node.attrs.checked) return true;
    if (!emptyTask(node)) tasks.push(node);
    return false;
  });
  return tasks;
}
// The document without its open tasks; lists and containers that end up
// empty are dropped or refilled so the document stays valid.
export function withoutOpenTasks(
  doc: PMNode,
  keep: (task: PMNode) => boolean = () => false,
): PMNode {
  const strip = (node: PMNode): PMNode | null => {
    if (node.type.name === "taskItem" && !node.attrs.checked && !keep(node) && !emptyTask(node))
      return null;
    if (node.isLeaf || node.isTextblock) return node;
    const children: PMNode[] = [];
    node.forEach((child) => {
      const kept = strip(child);
      if (kept) children.push(kept);
    });
    if (node.type.name === "taskList" && !children.length) return null;
    const content = Fragment.fromArray(children);
    if (node.type.validContent(content)) return node.copy(content);
    return node.type.createAndFill(node.attrs, content, node.marks);
  };
  return (
    strip(doc) || doc.type.createAndFill() || doc.type.schema.node("doc")
  );
}
// The document with its open tasks marked as copied on to the day `to`
// (#469, "Offene Aufgaben: kopieren"): the tasks withoutOpenTasks would
// take out (and their open subtasks, which travelled with them) are closed
// as continued – not open any more, not carried again. Each keeps the state
// it had (open, in progress, deferred) to show on its day (#536).
export function withContinuedTasks(
  doc: PMNode,
  to: string,
  keep: (task: PMNode) => boolean = () => false,
): PMNode {
  // `copied`: inside a task that was copied (its open subtasks went along).
  // Outside, the same tasks as openTasks finds: the topmost open ones; one
  // kept (the template's own) or empty stays as it is, subtasks included.
  const mark = (node: PMNode, copied: boolean): PMNode => {
    if (node.isLeaf || node.isTextblock) return node;
    let attrs = node.attrs;
    let inside = copied;
    if (node.type.name === "taskItem" && !node.attrs.checked) {
      if (!copied && (emptyTask(node) || keep(node))) return node;
      attrs = { ...node.attrs, ...statusAttrs("cancelled"), journalContinued: to, journalWas: taskStatusOf(node.attrs) };
      inside = true;
    }
    const children: PMNode[] = [];
    node.forEach((child) => children.push(mark(child, inside)));
    return node.type.create(attrs, children, node.marks);
  };
  return mark(doc, false);
}
// Open tasks prepared for the next day, marked with the day they are from.
export function carryTasks(tasks: PMNode[], from: string) {
  return tasks.map((task) =>
    task.type.create(
      { ...task.attrs, journalSince: task.attrs.journalSince || from, journalContinued: null, journalWas: null },
      task.content,
      task.marks,
    ),
  );
}
// The journal's template (if any) with the carried tasks as one list: at
// the top (the default), after the template, or directly below one of its
// headings (#247; after the template when it has no such heading).
export function dayDocument(tasks: PMNode[], template: PMNode[] = [], place: BlockPlace = { at: "top" }) {
  // The nodes' own schema (nodes of different instances cannot be combined).
  const s = (tasks[0] || template[0])?.type.schema || journalDocumentSchema();
  const body = template.length ? template : [s.node("paragraph")];
  // No template: the tasks come before the empty line to write in, wherever they go.
  const where = template.length ? place : { at: "top" as const };
  return s.node("doc", null, placeBlocks(body, tasks.length ? [s.node("taskList", null, tasks)] : [], where));
}
// The journal option "Offene Aufgaben" (#469): move (the default) or copy.
export const carryMode = (options: { carry?: "move" | "copy" }) => options.carry || "move";
// The journal option "Übernommene Aufgaben" (#247) as a place.
export const carriedPlace = (options: { carried?: "top" | "end" | "heading"; carriedHeading?: string }): BlockPlace => ({
  at: options.carried || "top",
  heading: options.carriedHeading || "",
});

export async function loadDocument(pageId: string) {
  const [row] = await orm.select({ state: documentsTable.state, html: documentsTable.html }).from(documentsTable).where(eq(documentsTable.page_id, pageId)).limit(1);
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, row?.state || htmlState(row?.html || ""));
  const doc = PMNode.fromJSON(journalDocumentSchema(), yDocToProsemirrorJSON(ydoc, "default"));
  return { ydoc, doc };
}
// A day's document (read only).
export async function dayDoc(pageId: string) {
  const { ydoc, doc } = await loadDocument(pageId);
  ydoc.destroy();
  return doc;
}
// Changes the stored Yjs document in place (a diff, no new generation), so
// editors that have the page open merge the change on their next sync.
export async function storeDocument(pageId: string, ydoc: Y.Doc, doc: PMNode) {
  ydoc.transact(() =>
    updateYFragment(ydoc, ydoc.getXmlFragment("default"), doc, {
      mapping: new Map(),
      isOMark: new Map(),
    }),
  );
  await orm
    .update(documentsTable)
    .set({ state: Y.encodeStateAsUpdate(ydoc), html: stateHtml(ydoc), updated_at: nowText() })
    .where(eq(documentsTable.page_id, pageId));
  documentChanged(pageId);
  await orm.update(pagesTable).set({ updated_at: nowText() }).where(eq(pagesTable.id, pageId));
}
