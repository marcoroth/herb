#!/usr/bin/env node

import { execSync } from "node:child_process"
import { copyFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"

const prismPath = execSync("bundle show prism", { encoding: "utf8" })
  .trim()
  .split("\n")
  .at(-1)
const targetDirectory = join("dist", "prism")
const targetPath = join(targetDirectory, "LICENSE.md")

mkdirSync(targetDirectory, { recursive: true })
copyFileSync(join(prismPath, "LICENSE.md"), targetPath)

console.log(`Copied Prism's license to ${targetPath}`)
