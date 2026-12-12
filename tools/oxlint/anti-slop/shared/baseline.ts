import type { Context, ESTree } from "@oxlint/plugins"

import { allowance } from "./allowlist.ts"

export { allowlistSchema as baselineSchema } from "./allowlist.ts"

export function reportOverBaseline(context: Context, program: ESTree.Program, violations: readonly { node: ESTree.Node; messageId: string }[]) {
  const [path, count] = allowance(context) ?? ["", 0]
  if (violations.length < count) {
    context.report({ node: program, messageId: "stale", data: { path, count: String(violations.length) } })
    return
  }
  if (violations.length === count) return
  for (const violation of violations) context.report(violation)
}
