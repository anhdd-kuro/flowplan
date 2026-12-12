import type { ESTree, SourceCode } from "@oxlint/plugins"

type Contract = "object" | "unknown" | "unknownReturn"

export function hasBroadType(
  type: ESTree.TSType,
  contract: Contract,
  sourceCode?: SourceCode,
  visited = new Set<ESTree.TSTypeAliasDeclaration>(),
): boolean {
  if (type.type === "TSParenthesizedType") return hasBroadType(type.typeAnnotation, contract, sourceCode, visited)
  if (type.type === "TSUnionType") return type.types.some((member) => hasBroadType(member, contract, sourceCode, visited))
  if (!sourceCode || type.type !== "TSTypeReference" || type.typeName.type !== "Identifier") {
    return type.type === (contract === "object" ? "TSObjectKeyword" : "TSUnknownKeyword")
  }

  const binding = sourceCode.getScope(type.typeName).references.find((reference) => reference.identifier === type.typeName)?.resolved
  if (!binding?.defs.length && contract === "unknownReturn" && (type.typeName.name === "Promise" || type.typeName.name === "PromiseLike")) {
    const value = type.typeArguments?.params[0]
    return value !== undefined && hasBroadType(value, contract, sourceCode, visited)
  }
  if (type.typeArguments?.params.length) return false
  const alias = binding?.defs.find((definition) => definition.node.type === "TSTypeAliasDeclaration")?.node
  if (alias?.type !== "TSTypeAliasDeclaration" || alias.typeParameters || visited.has(alias)) return false
  visited.add(alias)
  return hasBroadType(alias.typeAnnotation, contract, sourceCode, visited)
}
