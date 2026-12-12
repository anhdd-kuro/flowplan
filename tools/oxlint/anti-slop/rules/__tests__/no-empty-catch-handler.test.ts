import { RuleTester } from "oxlint/plugins-dev"

import { noEmptyCatchHandlerRule } from "../no-empty-catch-handler.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const error = { messageId: "emptyCatch" }

tester.run("anti-slop/no-empty-catch-handler", noEmptyCatchHandlerRule, {
  valid: [
    "save().catch(report)",
    "save().catch(() => { return report() })",
    "save().catch(() => { report(); return null })",
    "save()[method](() => {})",
    "save().catch((error) => report(error))",
    "save().then(done, (error) => setError(error))",
    "save().then(done)",
    "try { a() } catch {}",
  ],
  invalid: [
    { name: "bare return", code: "save().catch(() => { return })", errors: [error] },
    { name: "explicit return", code: "save().then(done, function () { return undefined })", errors: [error] },
    { name: "computed catch", code: "save()['catch'](() => {})", errors: [error] },
    { name: "computed then", code: "save()['then'](done, () => null)", errors: [error] },
    { name: "empty block", code: "save().catch(() => {})", errors: [error] },
    { name: "function expression", code: "save().catch(function () {})", errors: [error] },
    { name: "undefined", code: "save().catch(() => undefined)", errors: [error] },
    { name: "null", code: "save().catch(() => null)", errors: [error] },
    { name: "void 0", code: "save().catch(() => void 0)", errors: [error] },
    { name: "then rejection", code: "save().then(done, () => {})", errors: [error] },
  ],
})
