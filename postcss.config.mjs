// PostCSS for every style sheet Next builds (fork-owned, Tailwind step U0a,
// docs/research/tailwind-v4.md §4):
//   @tailwindcss/postcss  the entry modules/ui/ui/tailwind.css
//   legacyLayer           every other sheet into @layer legacy
// Turbopack require()s a plugin given as a string from its own worker, so a
// relative path does not resolve ("Cannot find module './scripts/…'"); a
// plugin object in the array form is used as it is. The config file itself
// is bundled, so the import below resolves from here.
import legacyLayer from "./scripts/postcss/legacy-layer.mjs";

export default {
  plugins: ["@tailwindcss/postcss", legacyLayer()],
};
