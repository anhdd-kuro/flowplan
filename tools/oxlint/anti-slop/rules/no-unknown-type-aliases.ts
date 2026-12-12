import { defineRule } from "@oxlint/plugins"

import { hasBroadType } from "../shared/lexical-type-parameters.ts"

/** Ban named aliases that merely conceal TypeScript's unknown top type. */
export const noUnknownTypeAliasesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow type aliases whose resolved type is unknown; unknown must remain visible at an allowed boundary.",
    },
    messages: {
      unknownAlias:
        "Type alias `{{alias}}` hides `unknown`. Keep `unknown` explicit at the parsing boundary or on an allowed `cause` field; otherwise use the parsed owner type.",
    },
  },
  createOnce(context) {
    return {
      TSTypeAliasDeclaration(alias) {
        if (!hasBroadType(alias.typeAnnotation, "unknown", context.sourceCode)) return
        context.report({
          node: alias.id,
          messageId: "unknownAlias",
          data: { alias: alias.id.name },
        })
      },
    }
  },
})
