// The notebook's selection chrome takes the accent, as the whiteboard's
// (#729): lasso, selection frame, handles, the text box being typed, the
// frames of pictures and shapes. The selection bar stays dark on purpose
// (DESIGN.md, "Auswahl auf Zeichenflächen").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { utilityStyles } from "./helpers/tailwind";

const css = readFileSync("app/globals.css", "utf8");
const SELECTORS = [
  ".ink-lasso",
  ".ink-selection rect",
  ".ink-handle",
  ".ink-rotate-stem",
  ".ink-handle-rotate",
  ".ink-text-input",
  ".ink-image-frame",
  ".ink-shape-outline",
  ".ink-shape-stem",
];
// Every block whose selector list names `selector` exactly.
function blocks(selector: string) {
  const found: string[] = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = rule.exec(css); m; m = rule.exec(css)) {
    const names = m[1].replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((s) => s.trim());
    if (names.includes(selector)) found.push(m[2]);
  }
  return found;
}

test("the ink selection chrome uses the accent token, not a fixed blue", async () => {
  for (const selector of SELECTORS) {
    const list = blocks(selector);
    assert.match(list.join(""), /var\(--blue\)/, `${selector} uses the accent`);
    for (const body of list) assert.doesNotMatch(body, /#1c7ed6/i, `${selector} uses var(--blue)`);
  }

  const classes = ["ink-image-whole", "ink-image-frame", "ink-text-input", "ink-shape-outline"].map((name) => {
    const file = name.startsWith("ink-image") ? "ink-picture" : name === "ink-text-input" ? "ink-layer" : "shape-editor";
    const source = readFileSync(`modules/notebooks/ui/ink/${file}.tsx`, "utf8");
    const value = [...source.matchAll(/className=\{?["`]([^"`$]+)/g)]
      .find((match) => match[1].split(/\s+/).includes(name));
    assert.ok(value, `${name} has utilities`);
    return value[1];
  });
  const styles = await utilityStyles(classes);
  for (const style of styles) assert.doesNotMatch(Object.values(style).join(" "), /#1c7ed6/i);
  assert.doesNotMatch(blocks(".ink-image-whole").join(""), /#1c7ed6/i);
  // Tailwind puts the color mix in @supports and emits the accent as its fallback.
  assert.equal(styles[0].outline, "1px dashed var(--blue)");
  assert.ok(classes[0].split(/\s+/).includes(
    "[outline:theme(--spacing-fixed-1)_dashed_color-mix(in_srgb,_var(--blue)_63%,_transparent)]",
  ));
});

test("the selection bar stays dark in both themes, documented as the exception", () => {
  assert.match(blocks(".ink-selection-bar").join(""), /background: #1d1c23/);
  assert.match(readFileSync("DESIGN.md", "utf8"), /\.ink-selection-bar/);
});
