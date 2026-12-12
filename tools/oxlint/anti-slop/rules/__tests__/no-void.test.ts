import { fileURLToPath } from "node:url"

import { RuleTester } from "oxlint/plugins-dev"

import { noVoidRule } from "../no-void.ts"

const filename = fileURLToPath(new URL("../../../../../src/a.ts", import.meta.url))
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const error = { messageId: "void" }

tester.run("anti-slop/no-void", noVoidRule, {
  valid: [
    "await save()",
    "save().catch(report)",
    "const run = () => { save().catch(report) }",
    "type Callback = () => void",
    "function f(): Promise<void> { return save() }",
    { code: "void save()", filename, options: [{ allow: { "src/a.ts": 1 } }] },
  ],
  invalid: [
    {
      name: "a matching suffix in a different package is not an allowance",
      code: "void save()",
      filename: fileURLToPath(new URL("../../../../../packages/other/src/a.ts", import.meta.url)),
      options: [{ allow: { "src/a.ts": 1 } }],
      errors: [error],
    },
    { name: "discarded promise", code: "void save()", errors: [error] },
    { name: "arrow body", code: "const run = () => void save()", errors: [error] },
    { name: "undefined", code: "const value = void 0", errors: [error] },
    {
      name: "stale baseline",
      code: "void save()",
      filename,
      options: [{ allow: { "src/a.ts": 2 } }],
      errors: [{ messageId: "stale" }],
    },
    {
      name: "over baseline",
      code: "void save(); void load()",
      filename,
      options: [{ allow: { "src/a.ts": 1 } }],
      errors: [error, error],
    },
  ],
})
