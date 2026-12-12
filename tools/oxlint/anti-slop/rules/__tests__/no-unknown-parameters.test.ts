import { RuleTester } from "oxlint/plugins-dev"

import { noUnknownParametersRule } from "../no-unknown-parameters.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const error = { messageId: "unknownParameter" }

tester.run("anti-slop/no-unknown-parameters", noUnknownParametersRule, {
  valid: ["function fail(cause: unknown) {}", "function parse(value: { payload: unknown }) {}"],
  invalid: [
    { code: "function parse(value: unknown) {}", errors: [error] },
    { code: "type Parser = (value: string | unknown) => string;", errors: [error] },
    { code: "class Wrapper { constructor(private value: (unknown)) {} }", errors: [error] },
  ],
})
