// Regenerate with node scripts/partial-utilities.mjs --write after changing
// migrated className strings, sync mappings or Tailwind source directories.
// Without --write, check the committed registrations.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { compile, __unstable__loadDesignSystem } from "tailwindcss";
import { parse } from "@babel/parser";
import { createRequire } from "node:module";

// Use the scanner shipped with the project’s PostCSS plugin.
const { Scanner } = createRequire(import.meta.resolve("@tailwindcss/postcss"))(
  "@tailwindcss/oxide",
);

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(resolve(root, file), "utf8");
const mapping = (name) =>
  JSON.parse(read(".claude/skills/sync-upstream/" + name + ".json"));
const files = new Map();
function register(selector, targets) {
  if (!/^\.[\w-]+$/.test(selector)) return;
  for (const file of targets ?? []) {
    if (!file.endsWith(".tsx")) continue;
    if (!files.has(file)) files.set(file, new Set());
    files.get(file).add(selector.slice(1));
  }
}
for (const { from, names, to } of mapping("rewrites").rewrites) {
  if (from?.endsWith(".css"))
    for (const name of names ?? []) register(name, to);
}
for (const { selector, to } of mapping("css-partials")) register(selector, to);

const file = resolve(root, "modules/ui/ui/tailwind.css");
const original = read(file);
const marker = "/* Partial JSX migrations outside the scanned files. */";
const block = /(?:@source inline\("[^"\n]+"\);\n)*/;
const start = original.indexOf(marker);
if (start < 0 || start !== original.lastIndexOf(marker))
  throw Error("Expected one partial utility marker");
const prefix = original.slice(0, start);
const tail = original.slice(start + marker.length).replace(/^\r?\n/, "");
const suffix = tail.slice(block.exec(tail)[0].length);
const base = prefix + suffix;
const options = {
  base: dirname(file),
  async loadStylesheet(id, dir) {
    const path = resolve(
      id.startsWith("tailwindcss/") ? resolve(root, "node_modules") : dir,
      id,
    );
    return { path, base: dirname(path), content: read(path) };
  },
};
const design = await __unstable__loadDesignSystem(base, options);
const compiler = await compile(base, options);

const scanner = new Scanner({ sources: compiler.sources });
const scanned = new Set(scanner.scan());
const scannedFiles = new Set(scanner.files);
const candidates = new Set();
// Read class values only. Conditions, component text and other JS strings
// often contain unrelated words that also compile as Tailwind utilities.
function collect(node, tokens) {
  if (!node) return;
  switch (node.type) {
    case "JSXExpressionContainer":
      return collect(node.expression, tokens);
    case "ConditionalExpression":
      collect(node.consequent, tokens);
      return collect(node.alternate, tokens);
    case "LogicalExpression":
      if (node.operator === "&&") collect(node.right, tokens);
      return;
    case "CallExpression":
      if (["cn", "clsx", "classNames"].includes(node.callee.name))
        for (const arg of node.arguments) collect(arg, tokens);
      return;
    case "TemplateLiteral":
      for (const part of [...node.quasis, ...node.expressions])
        collect(part, tokens);
      return;
    case "StringLiteral":
    case "TemplateElement": {
      for (const token of (node.value.cooked ?? node.value).split(/\s+/)) {
        if (token) tokens.push(token);
      }
    }
  }
}
for (const [file, hooks] of files) {
  if (scannedFiles.has(resolve(root, file))) continue;
  function visit(node) {
    if (node.type === "JSXAttribute" && node.name.name === "className") {
      const tokens = [];
      collect(node.value, tokens);
      if (tokens.some((t) => hooks.has(t)))
        for (const t of tokens) if (!hooks.has(t)) candidates.add(t);
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child))
        child.forEach((item) => item?.type && visit(item));
      else if (child?.type) visit(child);
    }
  }
  visit(
    parse(read(file), { sourceType: "module", plugins: ["typescript", "jsx"] }),
  );
}

// Bare legacy hooks such as collapse and sepia are also valid utilities.
// Only these bare names are intentional in the partial migrations.
const bare = new Set([
  "absolute",
  "block",
  "contents",
  "flex",
  "isolate",
  "relative",
  "uppercase",
]);
const missing = [...candidates]
  .filter(
    (token) =>
      !scanned.has(token) &&
      !design.invalidCandidates.has(token) &&
      (bare.has(token) || /[-[]/.test(token)) &&
      design.candidatesToCss([token])[0],
  )
  .sort();
const lines = [];
for (const token of missing) {
  if (/[\s"{}\\;]/.test(token))
    throw Error("Unsafe inline candidate: " + token);
  if (!lines.length || lines.at(-1).length + token.length > 104)
    lines.push(token);
  else lines[lines.length - 1] += " " + token;
}
const output =
  prefix +
  marker +
  "\n" +
  lines.map((line) => '@source inline("' + line + '");\n').join("") +
  suffix;
if (output !== original) {
  if (!process.argv.includes("--write"))
    throw Error("Run node scripts/partial-utilities.mjs --write");
  if (read(file) !== original)
    throw Error("Tailwind sources changed during generation");
  writeFileSync(file, output);
}
console.log(missing.length + " partial utilities registered");
