import { existsSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"

const WORKSPACE_MARKER = "pnpm-workspace.yaml"

const rootByDirectory = new Map<string, string>()

function workspaceRoot(directory: string): string {
  const cached = rootByDirectory.get(directory)

  if (cached !== undefined) {
    return cached
  }

  const parent = dirname(directory)
  const root = existsSync(resolve(directory, WORKSPACE_MARKER)) ? directory : parent === directory ? process.cwd() : workspaceRoot(parent)

  rootByDirectory.set(directory, root)

  return root
}

export function canonicalPath(filename: string) {
  const absolute = resolve(filename)

  return relative(workspaceRoot(dirname(absolute)), absolute).replaceAll("\\", "/")
}
