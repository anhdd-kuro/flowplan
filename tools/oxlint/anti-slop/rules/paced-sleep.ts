import { defineRule } from "@oxlint/plugins"

import { canonicalPath } from "../shared/canonical-path.ts"
import { isPaced, sleepVisitor, testCodePaths } from "./no-fixed-sleep.ts"

export const pacedSleep = defineRule({
  meta: {
    type: "suggestion",
    schema: [],
    docs: {
      description: "Warn on a fixed sleep acknowledged with a `// paced: <reason>` line comment, which no-fixed-sleep then leaves alone.",
    },
    messages: {
      paced: "Paced sleep acknowledged. Prefer a signal (event, deferred, fake timers). Keep only when it paces a recording.",
    },
  },
  create(context) {
    const testCode = testCodePaths.test(canonicalPath(context.physicalFilename))

    return sleepVisitor(context, (_program, real, pollHelper) => {
      if (!testCode || pollHelper) {
        return
      }

      for (const { report } of real) {
        if (isPaced(context.sourceCode, report)) {
          context.report({ node: report, messageId: "paced" })
        }
      }
    })
  },
})
