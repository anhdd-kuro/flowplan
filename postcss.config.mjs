// PostCSS for every style sheet Next builds (fork-owned, Tailwind step U0a,
// docs/research/tailwind-v4.md §4):
//   @tailwindcss/postcss    the entry modules/ui/ui/tailwind.css
//   flowplan-legacy-layer   every other sheet into @layer legacy
// Plugins are package names: Next's webpack loader rejects a plugin object
// ("Malformed PostCSS Configuration"), and Turbopack require()s a string
// from its own worker, where a relative path does not resolve. The fork's
// plugin is therefore a local package (scripts/postcss, a link: dependency
// in package.json), resolved from node_modules by both.
export default {
  plugins: ["@tailwindcss/postcss", "flowplan-legacy-layer"],
};
