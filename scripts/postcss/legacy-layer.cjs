// PostCSS plugin (fork-owned, Tailwind step U0a, docs/research/tailwind-v4.md §4):
// wraps every style sheet that is not the Tailwind entry into the cascade
// layer `legacy` at build time, so Tailwind's utilities (layer `utilities`)
// win over the old CSS whatever its specificity, without editing upstream's
// CSS files. Among themselves the old sheets keep their cascade: one layer
// orders by specificity and source order, as before.
//
// Style sheets from node_modules that the old code imports (KaTeX,
// @xyflow/react's base.css) go into `legacy` too, not `vendor`: they and
// the old rules override each other by specificity and order (`button {
// padding: 6px }` loses to `.react-flow__controls-button { padding: 4px }`),
// which only a shared layer keeps. With `vendor` below `legacy` the
// workflow canvas' buttons got 6px and its nodes `user-select: text`
// (computed-style diff, scripts/style-snapshot.mjs). `vendor` stays in the
// order for library CSS that new code brings in.
//
// Each wrapped sheet starts with the order statement, so the order holds in
// whichever chunk Next puts the sheet. Rules that may not sit in a layer
// block (@charset, @import, @namespace, @property) stay outside it, in
// front. Registered in postcss.config.mjs by its package name
// (scripts/postcss/package.json, a link: dependency): CommonJS, because
// Next's webpack loader require()s the package and calls what it returns.
const LAYER_ORDER = "properties, vendor, theme, base, legacy, components, utilities";
const ENTRY = /[\\/]modules[\\/]ui[\\/]ui[\\/]tailwind\.css$/;
const TOP_LEVEL = new Set(["charset", "import", "namespace", "property"]);

function layerFor(file) {
  return !file || ENTRY.test(file) ? null : "legacy";
}

function legacyLayer() {
  return {
    postcssPlugin: "flowplan-legacy-layer",
    Once(root, { AtRule }) {
      const layer = layerFor(root.source?.input?.file);
      if (!layer || !root.nodes.length) return;
      const kept = root.nodes.filter((node) => node.type === "atrule" && TOP_LEVEL.has(node.name.toLowerCase()));
      const wrapped = root.nodes.filter((node) => !kept.includes(node));
      const block = new AtRule({ name: "layer", params: layer });
      block.append(wrapped);
      root.removeAll();
      root.append(new AtRule({ name: "layer", params: LAYER_ORDER }), ...kept, block);
    },
  };
}
legacyLayer.postcss = true;
module.exports = Object.assign(legacyLayer, { LAYER_ORDER, layerFor });
