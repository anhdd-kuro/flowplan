import { RuleTester } from "oxlint/plugins-dev"

import { noForbiddenTermInSymbolNamesRule } from "../no-shape-in-symbol-names.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } })
const error = { messageId: "forbiddenSymbolName" }

tester.run("anti-slop/no-shape-in-symbol-names", noForbiddenTermInSymbolNamesRule, {
  valid: ['const label = "shape"', 'const view = <Icon title="Shape" />'],
  invalid: [
    { code: "const reSHAPEd = 1", errors: [error] },
    { code: "type ResponseShape = string", errors: [error] },
    { code: "class RecordView { #shape = 1 }", errors: [error] },
    { code: "const view = <ShapeIcon />", errors: [error] },
    { code: 'import { shapeKinds } from "./model"', errors: [error] },
    { code: "const data = { shape }", errors: [error] },
    { code: 'import { shape as otherShape } from "./model"', errors: [error, error] },
  ],
})
