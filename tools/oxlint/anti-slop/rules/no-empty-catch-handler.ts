import { defineRule } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"

import { baselineSchema, reportOverBaseline } from "../shared/baseline.ts"

function isEmptyHandler(node: ESTree.Node | undefined) {
  if (node?.type !== "ArrowFunctionExpression" && node?.type !== "FunctionExpression") return false
  let body = node.body
  if (body === null) return false
  if (body.type === "BlockStatement") {
    if (body.body.length === 0) return true
    const [statement] = body.body
    if (body.body.length !== 1 || statement?.type !== "ReturnStatement") return false
    if (!statement.argument) return true
    body = statement.argument
  }
  if (body.type === "Identifier") return body.name === "undefined"
  if (body.type === "Literal") return body.value === null
  return body.type === "UnaryExpression" && body.operator === "void" && body.argument.type === "Literal"
}

function rejectionHandler(node: ESTree.CallExpression) {
  const callee = node.callee
  if (callee.type !== "MemberExpression") return undefined
  const { property, computed } = callee
  const method = !computed && property.type === "Identifier" ? property.name : property.type === "Literal" ? property.value : undefined
  if (method === "catch") return node.arguments[0]
  if (method === "then") return node.arguments[1]
  return undefined
}

export const noEmptyCatchHandlerRule = defineRule({
  meta: {
    type: "problem",
    schema: baselineSchema,
    docs: {
      description: "Disallow promise rejection handlers that discard the error.",
    },
    messages: {
      emptyCatch: "This rejection handler discards the error. Report the failure or let it propagate with await.",
      stale:
        "This file now has {{count}} empty rejection handlers; lower its no-empty-catch-handler baseline entry for {{path}} in oxlint.strict.mjs to {{count}}, or remove the entry at 0.",
    },
  },
  create(context) {
    const violations: { node: ESTree.Node; messageId: string }[] = []
    return {
      CallExpression(node) {
        const handler = rejectionHandler(node)
        if (handler && isEmptyHandler(handler)) violations.push({ node: handler, messageId: "emptyCatch" })
      },
      "Program:exit"(program) {
        reportOverBaseline(context, program, violations)
      },
    }
  },
})
