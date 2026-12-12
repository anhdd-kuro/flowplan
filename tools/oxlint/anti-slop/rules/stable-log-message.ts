import { defineRule } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"

const levels = new Set(["trace", "debug", "info", "warn", "error", "fatal"])

const loggerNames = new Set(["log", "logger"])

function receiverName(node: ESTree.Node) {
  if (node.type === "Identifier") return node.name
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") return node.property.name
  return null
}

function isLogger(node: ESTree.Node) {
  const name = receiverName(node)
  return name !== null && (loggerNames.has(name) || name.endsWith("Logger"))
}

function isLogCall(callee: ESTree.Node) {
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.type === "Identifier" &&
    levels.has(callee.property.name) &&
    isLogger(callee.object)
  )
}

function isVariableMessage(argument: ESTree.Node) {
  if (argument.type === "TemplateLiteral") return argument.expressions.length > 0
  return argument.type === "BinaryExpression" && argument.operator === "+"
}

export const stableLogMessageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a stable log message; variable data goes in the fields object.",
    },
    messages: {
      variableMessage: "Log messages are stable strings. Move the variable parts into the fields object and keep the message a plain literal.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isLogCall(node.callee)) return
        for (const argument of node.arguments) {
          if (isVariableMessage(argument)) context.report({ node: argument, messageId: "variableMessage" })
        }
      },
    }
  },
})
