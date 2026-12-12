import type { ESTree, Scope, SourceCode, Variable } from "@oxlint/plugins"

function resolveVariable(sourceCode: SourceCode, identifier: ESTree.IdentifierReference): Variable | null {
  let scope: Scope | null = sourceCode.getScope(identifier)
  while (scope !== null) {
    const variable = scope.set.get(identifier.name)
    if (variable !== undefined) return variable
    scope = scope.upper
  }
  return null
}

function isGlobalName(sourceCode: SourceCode, expression: ESTree.Expression, name: string): boolean {
  if (expression.type !== "Identifier" || expression.name !== name) return false
  if (sourceCode.isGlobalReference(expression)) return true
  const variable = resolveVariable(sourceCode, expression)
  return variable === null || variable.defs.length === 0
}

function isProperty(node: ESTree.Expression, name: string): node is ESTree.MemberExpression {
  if (node.type !== "MemberExpression") return false
  const property = node.property
  if (!node.computed) return property.type === "Identifier" && property.name === name
  if (property.type === "Literal") return property.value === name
  return property.type === "TemplateLiteral" && property.expressions.length === 0 && property.quasis[0]?.value.cooked === name
}

export function isGlobalReflectMethodCall(sourceCode: SourceCode, callee: ESTree.Expression, methodName: string): boolean {
  if (!isProperty(callee, methodName)) return false
  const owner = callee.object
  return isGlobalName(sourceCode, owner, "Reflect") || (isProperty(owner, "Reflect") && isGlobalName(sourceCode, owner.object, "globalThis"))
}
