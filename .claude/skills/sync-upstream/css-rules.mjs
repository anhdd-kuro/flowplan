// Style sheets by rule, for the port list and the Tailwind checks
// (tests/tailwind-converted.test.ts): the CSS counterpart of a top-level
// declaration is a rule, keyed by its selector and the at-rules around it.
//
// rewrites.json takes CSS entries next to the code ones, for styles the fork
// re-implemented (a module converted to Tailwind):
//
//   { "from": "modules/viewers/ui/html-viewer.css",   the fork path of the upstream style sheet
//     "names": ["*"],                                 every rule of it, or
//     "selectors": [".html-viewer-frame"],            rules with one of these selectors, and/or
//     "prefixes": ["html-viewer-"],                   rules using a class with one of these prefixes, in any style sheet
//     "to": ["modules/viewers/ui/html-viewer.tsx"],   what holds the styles now (TSX, or the CSS that took the rules)
//     "note": "Tailwind: …" }
//
// A prefix is global: a rule upstream adds anywhere with such a class is
// rewritten too, and no style sheet but the entry's own `to` may keep one.
import postcss from "postcss";

/** @typedef {{ key: string, names: string[], ranges: [number, number][], selectors: string[], classes: string[] }} CssRule */

const CONTAINERS = new Set(["media", "supports", "container", "layer", "scope", "document", "starting-style"]);

// Class names in a selector (escapes kept simple: `\:` and friends are read through).
export function classesOf(selector) {
  return [...selector.matchAll(/\.((?:\\.|[A-Za-z0-9_-])+)/g)].map((m) => m[1].replace(/\\(.)/g, "$1"));
}

const clean = (s) => s.replace(/\s+/g, " ").trim();

// Rules in source order, a selector's repeats merged into one entry (like overloads).
// The comments right above a rule belong to it; a nested rule belongs to its outermost rule.
/** @param {string} text @returns {CssRule[]} */
export function cssRulesOf(text) {
  const root = postcss.parse(text);
  const byKey = new Map();
  const add = (key, node, selectors, startLine) => {
    const classes = [];
    node.walkRules?.((r) => void classes.push(...r.selectors.flatMap(classesOf)));
    classes.push(...selectors.flatMap(classesOf));
    const r = byKey.get(key) ?? { key, names: [key], ranges: [], selectors: [], classes: [] };
    r.ranges.push([startLine, node.source.end.line]);
    for (const s of selectors) if (!r.selectors.includes(s)) r.selectors.push(s);
    for (const c of classes) if (!r.classes.includes(c)) r.classes.push(c);
    byKey.set(key, r);
  };
  const walk = (container, context) => {
    // The comments right above the next node (no blank line between): { start, end }.
    let comment = null;
    for (const node of container.nodes ?? []) {
      const { line } = node.source.start;
      const touching = comment && comment.end + 1 >= line;
      if (node.type === "comment") {
        comment = { start: touching ? comment.start : line, end: node.source.end.line };
        continue;
      }
      const start = touching ? comment.start : line;
      comment = null;
      if (node.type === "rule") {
        const selectors = node.selectors.map(clean);
        add(context + selectors.join(", "), node, selectors, start);
      } else if (node.type === "atrule" && CONTAINERS.has(node.name) && node.nodes) {
        walk(node, `${context}@${node.name} ${clean(node.params)} › `);
      } else if (node.type === "atrule") {
        // @keyframes, @font-face, @property, @import: one unit each
        add(`${context}@${node.name}${node.params ? ` ${clean(node.params)}` : ""}`, node, [], start);
      }
      // a declaration at the top level (nesting) stays module scope
    }
  };
  walk(root, "");
  return [...byKey.values()];
}

/**
 * The CSS entry of rewrites.json that covers a rule of `forkFile`, or null.
 * `rule` null: lines outside any rule (module scope), covered only by "*".
 * @param {{ from: string, names?: string[], selectors?: string[], prefixes?: string[] }[]} rewrites
 * @param {string} forkFile @param {CssRule | null} rule
 */
export function cssRewriteOf(rewrites, forkFile, rule) {
  return (
    rewrites.find((r) => {
      if (r.from === forkFile && r.names?.includes("*")) return true;
      if (!rule) return false;
      if (r.from === forkFile && r.selectors?.some((s) => rule.selectors.includes(s))) return true;
      return !!r.prefixes?.some((p) => rule.classes.some((c) => c.startsWith(p)));
    }) ?? null
  );
}

export const isCssEntry = (r) => /\.css$/.test(r.from);
