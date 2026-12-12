import { basename } from "node:path"

import { defineRule } from "@oxlint/plugins"

const extension = String.raw`\.[cm]?[jt]sx?$`

const misnamedTest = new RegExp(String.raw`\.(?:spec|specs|tests)${extension}`, "u")
const fixtureWord = new RegExp(String.raw`(?:^|[-_.])fixtures?${extension}`, "u")
const namedFixture = new RegExp(String.raw`.\.fixture${extension}`, "u")
const misnamedHelper = new RegExp(String.raw`\.(?:test-helpers?|test-util|testutils?|test-utilities|helpers?|mocks?|stubs?|harness)${extension}`, "u")

const testDirectory = /(?:^|\/)(?:__tests?__|tests?|testing)\//u
const bareHelper = new RegExp(
  String.raw`(?:^|[-_])(?:test[-_]helpers?|test[-_]utils?|testutils?|test[-_]utilities|helpers?|mocks?|stubs?|harness)${extension}`,
  "u",
)

function nameKind(name: string, inTestDirectory: boolean) {
  if (misnamedTest.test(name)) return "test"
  if (fixtureWord.test(name) && !namedFixture.test(name)) return "fixture"
  if (!inTestDirectory) return undefined
  return misnamedHelper.test(name) || bareHelper.test(name) ? "helper" : undefined
}

export const testFileNames = defineRule({
  meta: {
    type: "suggestion",
    schema: [],
    docs: { description: "Name tests, fixtures and test helpers with the repository's suffixes." },
    messages: {
      test: "Name unit tests <subject>.test.ts.",
      fixture: "Name test data <subject>.fixture.ts.",
      helper: "Name test helpers, harnesses and mocks <subject>.test-utils.ts.",
    },
  },
  create(context) {
    return {
      Program(node) {
        const messageId = nameKind(basename(context.physicalFilename), testDirectory.test(context.physicalFilename.replaceAll("\\", "/")))
        if (messageId) context.report({ node, messageId })
      },
    }
  },
})
