import { defineRule } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"

import { baselineSchema, reportOverBaseline } from "../shared/baseline.ts"

export const noVoidRule = defineRule({
  meta: {
    type: "problem",
    schema: baselineSchema,
    docs: {
      description: "Disallow the void operator; await a promise or handle its rejection instead of discarding it.",
    },
    messages: {
      void: "Await the promise or handle its rejection with .catch(). Use a block body for a callback that returns nothing.",
      stale:
        "This file now has {{count}} void operators; lower its no-void baseline entry for {{path}} in oxlint.strict.mjs to {{count}}, or remove the entry at 0.",
    },
  },
  create(context) {
    const violations: { node: ESTree.Node; messageId: string }[] = []
    return {
      UnaryExpression(node) {
        if (node.operator === "void") violations.push({ node, messageId: "void" })
      },
      "Program:exit"(program) {
        reportOverBaseline(context, program, violations)
      },
    }
  },
})
