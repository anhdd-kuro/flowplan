// The shadcn/ui Button of modules/ui/ui/shadcn (Tailwind unit U3): Base UI's
// button with the variant's and size's classes, the caller's layout class
// last (cn resolves a conflict in its favour), and the classes Tailwind
// knows (the folder is an @source of modules/ui/ui/tailwind.css).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Button, buttonVariants } from "../modules/ui/ui/shadcn/button";

test("a Button renders Base UI's button with its variant and size", () => {
  const html = renderToStaticMarkup(createElement(Button, { variant: "outline", size: "sm", className: "mt-2 w-full" }, "Speichern"));
  assert.match(html, /^<button type="submit"[^>]* data-slot="button" class="[^"]+"[^>]*>Speichern<\/button>$/);
  const classes = html.match(/class="([^"]+)"/)![1].split(" ");
  for (const c of ["bg-background", "border-border", "h-7", "px-2", "mt-2", "w-full"]) assert.ok(classes.includes(c), c);
  assert.ok(!classes.includes("bg-primary"), "the default variant's background");
});

test("the defaults, and icon sizes drop the padding", () => {
  assert.match(buttonVariants(), /\bbg-primary\b.*\bh-8\b/);
  const icon = buttonVariants({ size: "icon" }).split(" ");
  assert.ok(icon.includes("p-0") && !icon.includes("py-0"), icon.join(" "));
});

// As a native <button>: without a type it submits its form; a given type stays.
test("a Button submits by default, like a native button; an explicit type is kept", () => {
  assert.match(renderToStaticMarkup(createElement(Button, null, "Speichern")), /^<button type="submit"/);
  assert.match(renderToStaticMarkup(createElement(Button, { type: "button" }, "Abbrechen")), /^<button type="button"/);
  assert.match(renderToStaticMarkup(createElement(Button, { type: "reset" }, "Zurücksetzen")), /^<button type="reset"/);
});
