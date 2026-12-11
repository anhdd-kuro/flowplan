import assert from "node:assert/strict";
import { test } from "node:test";
import { Schema } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Window } from "happy-dom";
import { openTaskPopover } from "../modules/editor-kit/task-popover";

test("task edits follow the original block through insertions and cut/paste, and stop after deletion", async () => {
  const win = new Window();
  const schema = new Schema({ nodes: {
    doc: { content: "(taskItem | table)*" },
    table: { content: "cell+" },
    cell: { content: "taskItem+" },
    taskItem: { attrs: { due: { default: null }, blockId: { default: null } } },
    text: {},
  } });
  const task = (blockId: string) => schema.nodes.taskItem.create({ blockId });
  const view = {
    state: EditorState.create({ doc: schema.nodes.doc.create(null, [task("original")]) }),
    editable: true,
    dispatch(tr: Transaction) { this.state = this.state.apply(tr); },
  };
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: win },
    document: { configurable: true, value: win.document },
  });
  try {
    const anchor = win.document.createElement("button") as unknown as HTMLElement;
    const dialog = openTaskPopover(view as unknown as EditorView, 0, anchor, { className: "task-due-popover", label: "Date", width: 300 });
    assert.ok(dialog);
    view.dispatch(view.state.tr.insert(0, task("sibling")));
    dialog.patch({ due: "2026-12-11" });
    assert.equal(view.state.doc.child(0).attrs.due, null);
    assert.equal(view.state.doc.child(1).attrs.due, "2026-12-11");
    view.dispatch(view.state.tr.delete(1, 2));
    const pasted = schema.nodes.table.create(null, schema.nodes.cell.create(null, task("original")));
    view.dispatch(view.state.tr.insert(1, pasted));
    dialog.patch({ due: "2026-12-12" });
    assert.equal(view.state.doc.child(1).child(0).child(0).attrs.due, "2026-12-12");
    view.dispatch(view.state.tr.replaceWith(1, 1 + pasted.nodeSize, [task("original"), task("original")]));
    dialog.patch({ due: "2026-12-13" });
    assert.equal(view.state.doc.child(1).attrs.due, null);
    assert.equal(view.state.doc.child(2).attrs.due, null);
    view.dispatch(view.state.tr.delete(1, 3));
    dialog.patch({ due: "2026-12-14" });
    assert.equal(view.state.doc.child(0).attrs.due, null);
    dialog.finish(false);
    assert.equal(win.document.querySelector("[role=dialog]"), null);
  } finally {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "window");
    await win.happyDOM.close();
  }
});
