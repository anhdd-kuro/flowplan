import { RuleTester } from "oxlint/plugins-dev"

import { noUnknownTypeAliasesRule } from "../no-unknown-type-aliases.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const error = { messageId: "unknownAlias" }

tester.run("anti-slop/no-unknown-type-aliases", noUnknownTypeAliasesRule, {
  valid: ["type User = { readonly id: string };", "type Alias = string; type UserId = Alias;"],
  invalid: [
    { code: "type Value = unknown | string;", errors: [error] },
    { code: "function parse() { type Value = unknown; }", errors: [error] },
    { code: "type T = unknown; type Identity<T> = T;", errors: [error] },
    { code: "type Alias = unknown;", errors: [error] },
    { code: "type Current = unknown;", errors: [error] },
    { code: "type UnknownValue = unknown; type Alias = UnknownValue;", errors: [error, error] },
  ],
})
