import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cssRulesOf } from "./css-rules.mjs";

const records = JSON.parse(readFileSync(process.argv[2] ?? "/tmp/knote-jsx-partial.json", "utf8"));
if (!Array.isArray(records) || !records.length) throw new Error("Expected a nonempty CSS partials array");
const sheets = new Map();
const strings = (xs) => Array.isArray(xs) && xs.length && xs.every((x) => typeof x === "string" && x.trim());
for (const { from, selector, to, properties } of records) {
  if (!sheets.has(from)) {
    const rules = cssRulesOf(readFileSync(from, "utf8"));
    sheets.set(from, new Set(rules.flatMap((rule) => rule.selectors)));
  }
  if (!sheets.get(from).has(selector) || !strings(properties) || !strings(to) || !to.every((file) => existsSync(file))) {
    throw new Error(`Check the retained selector, moved properties and JSX paths for ${from} ${selector}`);
  }
}
const rows = records.map(({ from, selector, to, properties }) => JSON.stringify({ from, selector, to, properties }));
writeFileSync(new URL("./css-partials.json", import.meta.url), `[\n  ${rows.sort().join(",\n  ")}\n]\n`);
