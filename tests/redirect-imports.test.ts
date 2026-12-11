// redirect-imports.mjs (.claude/skills/sync-upstream): import lines of the moved
// upstream trees pointed where HEAD imports from – names cut into another
// file (redirects) and packages the fork replaced by a file of its own
// (packages: upstream's Radix dropdown menu → the Base UI facade).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exportsOf, redirect, redirectPackages } from "../.claude/skills/sync-upstream/redirect-imports.mjs";

const PACKAGES = [{ from: "@radix-ui/react-dropdown-menu", to: "modules/ui/ui/dropdown-menu.tsx" }];

test("a namespace import of the package points at the fork file, with @/ under modules/ and app/", () => {
  const { text, notes } = redirectPackages("modules/tasks/ui/task-bell.tsx", 'import * as Dropdown from "@radix-ui/react-dropdown-menu";\n', PACKAGES);
  assert.equal(text, 'import * as Dropdown from "@/modules/ui/ui/dropdown-menu";\n');
  assert.deepEqual(notes, ["modules/tasks/ui/task-bell.tsx: @radix-ui/react-dropdown-menu → modules/ui/ui/dropdown-menu.tsx"]);
  assert.equal(redirectPackages("app/page.tsx", "import * as D from '@radix-ui/react-dropdown-menu';", PACKAGES).text, "import * as D from '@/modules/ui/ui/dropdown-menu';");
});

test("every import form of exactly that package is rewritten; a file elsewhere gets a relative specifier", () => {
  const source = [
    'import { Root, type DropdownMenuProps } from "@radix-ui/react-dropdown-menu";',
    'import type * as T from "@radix-ui/react-dropdown-menu";',
    'export { Item } from "@radix-ui/react-dropdown-menu";',
    'import "@radix-ui/react-dropdown-menu";',
    'const lazy = () => import("@radix-ui/react-dropdown-menu");',
    'import * as Dialog from "@radix-ui/react-dialog";',
    'import * as Other from "@radix-ui/react-dropdown-menu-extra";',
    'const text = "@radix-ui/react-dropdown-menu";',
    "",
  ].join("\n");
  const { text } = redirectPackages("scripts/demo/menu.tsx", source, PACKAGES);
  assert.equal(
    text,
    [
      'import { Root, type DropdownMenuProps } from "../../modules/ui/ui/dropdown-menu";',
      'import type * as T from "../../modules/ui/ui/dropdown-menu";',
      'export { Item } from "../../modules/ui/ui/dropdown-menu";',
      'import "../../modules/ui/ui/dropdown-menu";',
      'const lazy = () => import("../../modules/ui/ui/dropdown-menu");',
      'import * as Dialog from "@radix-ui/react-dialog";',
      'import * as Other from "@radix-ui/react-dropdown-menu-extra";',
      'const text = "@radix-ui/react-dropdown-menu";',
      "",
    ].join("\n"),
  );
});

test("only parsed module specifiers change: a comment before the string is fine, strings and comments that look like imports stay", () => {
  const source = [
    'import * as Dropdown from /* Radix */ "@radix-ui/react-dropdown-menu";',
    "export {",
    "  Root,",
    '} from // the menu',
    "  '@radix-ui/react-dropdown-menu';",
    'type Props = import("@radix-ui/react-dropdown-menu").DropdownMenuProps;',
    '// import * as Old from "@radix-ui/react-dropdown-menu";',
    'const doc = `import "@radix-ui/react-dropdown-menu"`;',
    'const hint = \'from "@radix-ui/react-dropdown-menu"\';',
    "",
  ].join("\n");
  const { text, notes } = redirectPackages("modules/x/ui/menu.tsx", source, PACKAGES);
  assert.equal(
    text,
    [
      'import * as Dropdown from /* Radix */ "@/modules/ui/ui/dropdown-menu";',
      "export {",
      "  Root,",
      '} from // the menu',
      "  '@/modules/ui/ui/dropdown-menu';",
      'type Props = import("@/modules/ui/ui/dropdown-menu").DropdownMenuProps;',
      '// import * as Old from "@radix-ui/react-dropdown-menu";',
      'const doc = `import "@radix-ui/react-dropdown-menu"`;',
      'const hint = \'from "@radix-ui/react-dropdown-menu"\';',
      "",
    ].join("\n"),
  );
  assert.equal(notes.length, 1);
  // A file that only mentions the package keeps its text and gets no note.
  const mention = '// was "@radix-ui/react-dropdown-menu"\nexport const x = 1;\n';
  assert.deepEqual(redirectPackages("modules/x/a.ts", mention, PACKAGES), { text: mention, notes: [] });
});

test("the fork file itself and files without the package stay as they are", () => {
  const facade = 'import { Menu } from "@base-ui/react/menu";\n// replaces "@radix-ui/react-dropdown-menu"\n';
  assert.equal(redirectPackages("modules/ui/ui/dropdown-menu.tsx", facade, PACKAGES).text, facade);
  const plain = 'import { useState } from "react";\n';
  assert.deepEqual(redirectPackages("modules/x/ui/a.tsx", plain, PACKAGES), { text: plain, notes: [] });
});

test("redirect() applies packages and the name redirects in one pass", () => {
  const redirects = [{ from: "modules/journal/journal-extras.ts", to: "modules/page-locks/page-locks.ts", names: ["pageShielded"] }];
  const source = ['import * as Dropdown from "@radix-ui/react-dropdown-menu";', 'import { pageShielded, journalTitle } from "@/modules/journal/journal-extras";', ""].join("\n");
  const { text, notes } = redirect("modules/chat/ui/chat.tsx", source, redirects, PACKAGES);
  assert.equal(
    text,
    [
      'import * as Dropdown from "@/modules/ui/ui/dropdown-menu";',
      'import { journalTitle } from "@/modules/journal/journal-extras";',
      'import { pageShielded } from "@/modules/page-locks/page-locks";',
      "",
    ].join("\n"),
  );
  assert.equal(notes.length, 2);
  // Without packages (older callers): unchanged behaviour.
  assert.match(redirect("modules/chat/ui/chat.tsx", source, redirects).text, /@radix-ui\/react-dropdown-menu/);
});

test("names the facade does not export are reported to port by hand: named imports, type imports, namespace members, re-exports, import types", () => {
  const source = [
    'import { DropdownMenuItem, Root, type DropdownMenuSeparatorProps } from "@radix-ui/react-dropdown-menu";',
    'import * as Dropdown from "@radix-ui/react-dropdown-menu";',
    'export { Arrow as MenuArrow, Item } from "@radix-ui/react-dropdown-menu";',
    'type Scope = import("@radix-ui/react-dropdown-menu").DropdownMenuLabelProps;',
    "const el = <Dropdown.Root><Dropdown.Arrow /><Dropdown.Content /></Dropdown.Root>;",
    "let p: Dropdown.DropdownMenuProps | Dropdown.DropdownMenuGroupProps;",
    "Dropdown.createDropdownMenuScope();",
    "",
  ].join("\n");
  const { notes } = redirectPackages("modules/x/ui/menu.tsx", source, PACKAGES);
  assert.deepEqual(notes, [
    "modules/x/ui/menu.tsx: @radix-ui/react-dropdown-menu → modules/ui/ui/dropdown-menu.tsx",
    "modules/x/ui/menu.tsx: PORT BY HAND – Arrow, DropdownMenuGroupProps, DropdownMenuItem, DropdownMenuLabelProps, DropdownMenuSeparatorProps, createDropdownMenuScope from @radix-ui/react-dropdown-menu: modules/ui/ui/dropdown-menu.tsx does not export them",
  ]);
  // What the fork's files use today is all there: no note but the redirect.
  const today = 'import * as Dropdown from "@radix-ui/react-dropdown-menu";\nconst m = <Dropdown.Root><Dropdown.Trigger /><Dropdown.Portal><Dropdown.Content><Dropdown.Item /></Dropdown.Content></Dropdown.Portal></Dropdown.Root>;\n';
  assert.equal(redirectPackages("modules/x/ui/b.tsx", today, PACKAGES).notes.length, 1);
});

test("exportsOf reads a fork file's exports; unknown for a missing file", () => {
  const names = exportsOf("modules/ui/ui/dropdown-menu.tsx");
  for (const n of ["Root", "Trigger", "Content", "Item", "SubContent", "DropdownMenuProps", "PointerDownOutsideEvent"]) assert.ok(names?.has(n), n);
  assert.equal(names?.has("useFinalFocus"), false, "not exported");
  assert.equal(exportsOf("modules/ui/ui/no-such-file.tsx"), null);
});

test("redirects.json records the page-lock checks at their upstream origins, not at the re-exporting files", () => {
  const redirects = JSON.parse(readFileSync(".claude/skills/sync-upstream/redirects.json", "utf8")).redirects;
  // Upstream callers import the lock checks from lib/journal-extras.ts; in
  // the fork they live in page-lock-check.ts (the names that stayed in the
  // older split still point at page-locks.ts).
  const journal = redirect("modules/x/caller.ts", 'import { journalLocked, settingsRow, inPinJournal, journalSettings } from "@/modules/journal/journal-extras";\n', redirects);
  assert.equal(
    journal.text,
    [
      'import { journalSettings } from "@/modules/journal/journal-extras";',
      'import { journalLocked, settingsRow } from "@/modules/page-locks/page-lock-check";',
      'import { inPinJournal } from "@/modules/page-locks/page-locks";',
      "",
    ].join("\n"),
  );
  const prot = redirect("modules/x/caller.ts", 'import { spaceUnlocked, PROTECTED_LOCKED, anyProtected } from "@/modules/page-locks/protected-pages";\n', redirects);
  assert.equal(
    prot.text,
    [
      'import { anyProtected } from "@/modules/page-locks/protected-tree";',
      'import { spaceUnlocked, PROTECTED_LOCKED } from "@/modules/page-locks/page-lock-check";',
      "",
    ].join("\n"),
  );
  // encryptedPageIds (upstream lib/e2ee-server.ts) lives in e2ee-encrypted.ts;
  // the names that stayed keep importing e2ee-server.ts.
  const e2ee = redirect("modules/x/caller.ts", 'import { encryptedPageIds, identityOf } from "@/modules/auth/e2ee-server";\n', redirects);
  assert.equal(
    e2ee.text,
    [
      'import { identityOf } from "@/modules/auth/e2ee-server";',
      'import { encryptedPageIds } from "@/modules/auth/e2ee-encrypted";',
      "",
    ].join("\n"),
  );
  // page-locks.ts re-exports the checks for its other callers: an import
  // from there is already where HEAD imports from and stays as it is.
  const reexport = 'import { journalLocked } from "@/modules/page-locks/page-locks";\n';
  assert.deepEqual(redirect("modules/x/caller.ts", reexport, redirects), { text: reexport, notes: [] });
});

test("redirects.json lists the dropdown menu package and its fork file exists", () => {
  const map = JSON.parse(readFileSync(".claude/skills/sync-upstream/redirects.json", "utf8")) as { packages: { from: string; to: string }[] };
  const entry = map.packages.find((p) => p.from === "@radix-ui/react-dropdown-menu");
  assert.equal(entry?.to, "modules/ui/ui/dropdown-menu.tsx");
  assert.ok(readFileSync(entry!.to, "utf8").includes("@base-ui/react/menu"));
});
