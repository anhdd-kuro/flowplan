// The fork's theme names `cn build` cannot read from a stylesheet yet
// (scripts/cn-tables.mjs passes this file as `--config`).
//
// The type scale of app/globals.css (`:root { --text-2xs … --text-lg }`).
// tailwind-merge's defaults treat `xs-plus`, `sm-plus`, `md-plus` as colours
// (`cn("text-xs-plus text-foreground")` would drop the size), so they are
// registered as font sizes here. tests/cn.test.ts fails when this list and
// globals.css disagree, and, once modules/ui/ui/tailwind.css exists (U0b),
// when its `@theme` declares another `--text-*`.
// TODO(U0b): when tailwind.css maps the scale with `@theme inline`,
// scripts/cn-tables.mjs reads it (`css`); this list then only adds the
// safelist that keeps the scale's group in the tables.
export const TEXT_SIZES = ["2xs", "xs", "xs-plus", "sm", "sm-plus", "md", "md-plus", "base", "lg"];
// The fixed sizes of the old CSS that converted code keeps (tailwind.css,
// `--text-13px`): sizes as well, not colours.
export const FIXED_TEXT_SIZES = ["13px", "14px"];

export default {
  extend: { classGroups: { "font-size": [{ text: [...TEXT_SIZES, ...FIXED_TEXT_SIZES] }] } },
};
