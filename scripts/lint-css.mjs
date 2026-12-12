import { globSync, readFileSync } from "node:fs";
import postcss from "postcss";

for (const file of globSync(["app/**/*.css", "modules/**/*.css"]).sort()) {
  const root = postcss.parse(readFileSync(file, "utf8"), { from: file });
  root.walkAtRules(/^apply$/i, (rule) => {
    const { line, column } = rule.source.start;
    console.error(
      `${file}:${line}:${column} [css/no-apply] Replace @apply with utility classes in JSX or plain CSS declarations.`,
    );
    process.exitCode = 1;
  });
}
