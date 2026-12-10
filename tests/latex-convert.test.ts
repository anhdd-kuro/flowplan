// Formulas that ended up as text become real formulas
// (modules/math/latex-convert.ts, the text menu's "LaTeX → Formeln").
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@tiptap/pm/state";
import type { Node } from "@tiptap/pm/model";
import { documentSchema } from "../modules/document-model/document-schema";
import { latexToFormulas } from "../modules/math/latex-convert";

const schema = documentSchema();
const p = (...content: Node[]) => schema.nodes.paragraph.create(null, content);
const text = (value: string) => schema.text(value);
const doc = (...blocks: Node[]) => schema.nodes.doc.create(null, blocks);
const convert = (d: Node) => {
  const state = EditorState.create({ schema, doc: d });
  const tr = latexToFormulas(state, 0, d.content.size);
  return tr ? JSON.parse(JSON.stringify(tr.doc.toJSON().content)) : null;
};
const inline = (expression: string) => ({ type: "mathInline", attrs: { expression } });

test("a paragraph of only display formulas becomes formula blocks", () => {
  const out = convert(doc(p(text("\\[ a^2 \\] $$b$$"))));
  assert.deepEqual(
    out?.map((n: { type: string; attrs?: { expression?: string } }) => [n.type, n.attrs?.expression]),
    [
      ["mathBlock", "a^2"],
      ["mathBlock", "b"],
    ],
  );
});

test("formulas inside a sentence become inline formulas; the text and other formulas stay", () => {
  const out = convert(doc(p(text("Es gilt \\(x+1\\) und "), schema.nodes.mathInline.create({ expression: "y" }), text(" sowie $$z$$."))));
  assert.deepEqual(out?.[0].content, [
    { type: "text", text: "Es gilt " },
    inline("x+1"),
    { type: "text", text: " und " },
    inline("y"),
    { type: "text", text: " sowie " },
    inline("z"),
    { type: "text", text: "." },
  ]);
});

test("code blocks and text without LaTeX are left alone", () => {
  assert.equal(convert(doc(schema.nodes.codeBlock.create(null, [text("\\[ a \\]")]))), null);
  assert.equal(convert(doc(p(text("costs $5 and $10")))), null);
});
