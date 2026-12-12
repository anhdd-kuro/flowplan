import { RuleTester } from "oxlint/plugins-dev"

import { noChainedTypeAssertionsRule } from "../no-chained-type-assertions.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const error = { messageId: "chained" }

tester.run("anti-slop/no-chained-type-assertions", noChainedTypeAssertionsRule, {
  valid: ["const id = value! as UserId;", "const result = parse(value as Input) as Result;"],
  invalid: [
    { code: "const id = (value as unknown)! as UserId;", errors: [error] },
    { code: "const id = ((value as unknown) satisfies unknown) as UserId;", errors: [error] },
    { code: "const id = <UserId>((value as string) as unknown)!;", errors: [error] },
  ],
})
