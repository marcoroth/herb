import fs from "fs"
import path from "path"

import { ruleDocumentationUrl } from "@herb-tools/linter"
import { RETIRED_RULES } from "../../javascript/packages/linter/src/retired-rules.js"

function redirectPage(ruleName: string): string {
  const target = `/linter/rules/${ruleName}`

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Redirecting to ${ruleName}</title>
    <link rel="canonical" href="${ruleDocumentationUrl(ruleName)}">
    <script>location.replace("${target}" + location.search + location.hash)</script>
    <meta http-equiv="refresh" content="0; url=${target}">
  </head>
  <body>
    <p>This page has moved to <a href="${target}">${ruleName}</a>.</p>
  </body>
</html>
`
}

// Function to write pages that redirect from retired linter rules to the rules that replace them
export function generateRuleRedirects(outDir: string) {
  const targetRulesDir = path.join(outDir, "linter/rules")

  for (const [retiredRule, replacement] of RETIRED_RULES) {
    fs.writeFileSync(path.join(targetRulesDir, `${retiredRule}.html`), redirectPage(replacement))
  }

  return RETIRED_RULES.size
}
