import { defineRule } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"

import { allowlistSchema, reportAllowed } from "../shared/allowlist.ts"

const localeMethods = new Set(["toLocaleDateString", "toLocaleString"])

function memberName(node: ESTree.Node) {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier" ? node.property.name : null
}

function isDateTimeFormat(callee: ESTree.Node) {
  return (
    memberName(callee) === "DateTimeFormat" &&
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Intl"
  )
}

function keyName(property: ESTree.Node) {
  if (property.type !== "Property" || property.computed) return null
  if (property.key.type === "Identifier") return property.key.name
  return property.key.type === "Literal" ? String(property.key.value) : null
}

function isMonthDayOnly(options: ESTree.Node | undefined): options is ESTree.ObjectExpression {
  if (options?.type !== "ObjectExpression") return false
  if (options.properties.some((property) => property.type === "SpreadElement")) return false
  const keys = new Set(options.properties.map(keyName))
  return keys.has("month") && keys.has("day") && !keys.has("year")
}

export const noMonthDayFormatRule = defineRule({
  meta: {
    type: "problem",
    schema: allowlistSchema,
    docs: {
      description: "Disallow Intl month and day options without a year.",
    },
    messages: {
      monthDay: "Include the year or use displayDate from @/modules/shared/display-date.",
      stale:
        "This file now has {{count}} month/day formats; lower its anti-slop/no-month-day-format allow entry for {{path}} in oxlint.strict.mjs to {{count}}, or remove the entry at 0.",
    },
  },
  create(context) {
    const violations: ESTree.Node[] = []
    const check = (node: ESTree.CallExpression | ESTree.NewExpression) => {
      const formats = isDateTimeFormat(node.callee) || localeMethods.has(memberName(node.callee) ?? "")
      const options = node.arguments[1]
      if (formats && isMonthDayOnly(options)) violations.push(options)
    }
    return {
      CallExpression: check,
      NewExpression: check,
      "Program:exit"(program) {
        reportAllowed(context, program, violations, "monthDay")
      },
    }
  },
})
