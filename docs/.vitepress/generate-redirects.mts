import fs from "fs"
import path from "path"

import { rules, ruleDocumentationUrl } from "@herb-tools/linter"
import { currentRuleNamesFor } from "../../javascript/packages/linter/src/renamed-rules.js"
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

// Function to write pages that redirect from the former names of linter rules to their current pages
export function generateRuleRedirects(outDir: string) {
  const redirects = new Map([...RETIRED_RULES, ...currentRuleNamesFor(rules)])
  const targetRulesDir = path.join(outDir, "linter/rules")

  for (const [formerName, ruleName] of redirects) {
    fs.writeFileSync(path.join(targetRulesDir, `${formerName}.html`), redirectPage(ruleName))
  }

  return redirects.size
}
