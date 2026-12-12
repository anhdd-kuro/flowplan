import { eslintCompatPlugin } from "@oxlint/plugins"

import { effectHooksOnlyRule } from "./rules/effect-hooks-only.ts"
import { noChainedTypeAssertionsRule } from "./rules/no-chained-type-assertions.ts"
import { noCommentsRule } from "./rules/no-comments.ts"
import { noConditionalEmptyObjectSpreadRule } from "./rules/no-conditional-empty-object-spread.ts"
import { noEmptyCatchHandlerRule } from "./rules/no-empty-catch-handler.ts"
import { noFixedSleep } from "./rules/no-fixed-sleep.ts"
import { noFlakeMasking } from "./rules/no-flake-masking.ts"
import { noKnownValueWideningRule } from "./rules/no-known-value-widening.ts"
import { noModuleMockingRule } from "./rules/no-module-mocking.ts"
import { noMonthDayFormatRule } from "./rules/no-month-day-format.ts"
import { noObjectParametersRule } from "./rules/no-object-parameters.ts"
import { noReflectApplyRule } from "./rules/no-reflect-apply.ts"
import { noReflectGetRule } from "./rules/no-reflect-get.ts"
import { noRemovableEffectRule } from "./rules/no-removable-effect.ts"
import { noRuntimeTypeofRule } from "./rules/no-runtime-typeof.ts"
import { noForbiddenTermInSymbolNamesRule } from "./rules/no-shape-in-symbol-names.ts"
import { noTestDoubles } from "./rules/no-test-doubles.ts"
import { noUnknownParametersRule } from "./rules/no-unknown-parameters.ts"
import { noUnknownReturnsRule } from "./rules/no-unknown-returns.ts"
import { noUnknownTypeAliasesRule } from "./rules/no-unknown-type-aliases.ts"
import { noUnsafeDictionaryTypeRule } from "./rules/no-unsafe-dictionary-type.ts"
import { noUnsignaledPoll } from "./rules/no-unsignaled-poll.ts"
import { noVoidRule } from "./rules/no-void.ts"
import { noWidenThenAssertRule } from "./rules/no-widen-then-assert.ts"
import { pacedSleep } from "./rules/paced-sleep.ts"
import { requireSafetyCommentForTypeAssertionRule } from "./rules/require-safety-comment-for-type-assertion.ts"
import { stableLogMessageRule } from "./rules/stable-log-message.ts"
import { strictMsw } from "./rules/strict-msw.ts"
import { testFileNames } from "./rules/test-file-names.ts"

/** Generic Oxlint rules that reject low-evidence and low-signal implementation patterns. */
const antiSlopPlugin = eslintCompatPlugin({
  meta: { name: "anti-slop" },
  rules: {
    "effect-hooks-only": effectHooksOnlyRule,
    "no-removable-effect": noRemovableEffectRule,
    "no-chained-type-assertions": noChainedTypeAssertionsRule,
    "no-comments": noCommentsRule,
    "no-conditional-empty-object-spread": noConditionalEmptyObjectSpreadRule,
    "no-empty-catch-handler": noEmptyCatchHandlerRule,
    "no-known-value-widening": noKnownValueWideningRule,
    "no-fixed-sleep": noFixedSleep,
    "no-flake-masking": noFlakeMasking,
    "paced-sleep": pacedSleep,
    "no-test-doubles": noTestDoubles,
    "no-unsignaled-poll": noUnsignaledPoll,
    "strict-msw": strictMsw,
    "test-file-names": testFileNames,
    "no-module-mocking": noModuleMockingRule,
    "no-object-parameters": noObjectParametersRule,
    "no-reflect-apply": noReflectApplyRule,
    "no-reflect-get": noReflectGetRule,
    "no-runtime-typeof": noRuntimeTypeofRule,
    "no-unsafe-dictionary-type": noUnsafeDictionaryTypeRule,
    "no-shape-in-symbol-names": noForbiddenTermInSymbolNamesRule,
    "no-unknown-parameters": noUnknownParametersRule,
    "no-unknown-returns": noUnknownReturnsRule,
    "no-unknown-type-aliases": noUnknownTypeAliasesRule,
    "no-void": noVoidRule,
    "no-widen-then-assert": noWidenThenAssertRule,
    "require-safety-comment-for-type-assertion": requireSafetyCommentForTypeAssertionRule,
    "no-month-day-format": noMonthDayFormatRule,
    "stable-log-message": stableLogMessageRule,
  },
})

export default antiSlopPlugin
