// postcss.config.mjs (fork-owned, Tailwind step U0a, docs/research/tailwind-v4.md
// §4) loads in Next's webpack loader too, not only in Turbopack: webpack
// accepts plugins only as package names, and the legacy-layer plugin it loads
// wraps an old sheet into @layer legacy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import postcss from "postcss";

const require = createRequire(import.meta.url);
const { getPostCssPlugins } = require("next/dist/build/webpack/config/blocks/css/plugins.js");

test("webpack's PostCSS loader accepts the config and wraps an old sheet into @layer legacy", async () => {
  const plugins = await getPostCssPlugins(process.cwd(), []);
  const names = plugins.map((p: { (): { postcssPlugin?: string } }) => p().postcssPlugin);
  assert.ok(names.includes("flowplan-legacy-layer"), `plugins: ${names.join(", ")}`);
  const legacy = plugins[names.indexOf("flowplan-legacy-layer")];
  const out = await postcss([legacy]).process(".a { color: red }", { from: "/x/modules/home/ui/home.css" });
  assert.match(out.css, /@layer legacy \{/);
});
