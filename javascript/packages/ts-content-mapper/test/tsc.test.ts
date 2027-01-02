import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, test } from "vitest"

const directory = dirname(fileURLToPath(import.meta.url))
const project = join(directory, "fixtures/project")
const typescript = dirname(createRequire(import.meta.url).resolve("@typescript/native/package.json"))

function tsc(...options: string[]) {
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [join(typescript, "bin/tsc"), "--project", project, "--pretty", "false", ...options],
    { cwd: project, encoding: "utf8" },
  )

  return { output: stdout + stderr, status }
}

describe("tsc", () => {
  test("reports invalid attributes at their position in the template", () => {
    const { output, status } = tsc("--runExternalCode")

    expect(output).toMatchSnapshot()
    expect(status).toBe(2)
  }, 30_000)
})
