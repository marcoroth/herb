import { dirname, join, resolve } from "path"
import { existsSync, readFileSync, writeFileSync } from "fs"

export const CONTENT_MAPPER_PACKAGE = "@herb-tools/ts-content-mapper"
export const HERB_TSCONFIG_FILE = "tsconfig.herb.json"

const TSCONFIG_FILE = "tsconfig.json"
const TYPESCRIPT_PACKAGES = ["typescript", "@typescript/native"]
const MINIMUM_TYPESCRIPT_VERSION = [7, 1] as const

function packageVersion(packagePath: string): string | null {
  if (!existsSync(packagePath)) return null

  try {
    const { version } = JSON.parse(readFileSync(packagePath, "utf-8"))

    return typeof version === "string" ? version : null
  } catch {
    return null
  }
}

/**
 * Collects the TypeScript versions Node.js can resolve from the project, also from the root of a workspace.
 * A project can have TypeScript 7 as `@typescript/native` next to an older `typescript`.
 */
function installedTypeScriptVersions(projectPath: string): string[] {
  const versions: string[] = []
  let directory = resolve(projectPath)

  while (true) {
    for (const name of TYPESCRIPT_PACKAGES) {
      const version = packageVersion(join(directory, "node_modules", name, "package.json"))

      if (version) versions.push(version)
    }

    const parent = dirname(directory)

    if (parent === directory) return versions

    directory = parent
  }
}

function supportsContentMappers(version: string): boolean {
  const [major, minor] = version.split(".").map(Number)
  const [minimumMajor, minimumMinor] = MINIMUM_TYPESCRIPT_VERSION

  return major > minimumMajor || (major === minimumMajor && minor >= minimumMinor)
}

/**
 * Creates a `tsconfig.herb.json` that type-checks the templates of a project with TypeScript 7.1 or later.
 *
 * The content mapper gets its own config, because `tsc` fails without `--runExternalCode` as soon as
 * the `tsconfig.json` of the project has one.
 *
 * Returns true if the file was created, false if the project doesn't need it or already has it
 */
export function addTypeScriptContentMapper(projectPath: string): boolean {
  const tsconfigPath = join(projectPath, TSCONFIG_FILE)
  const herbTsconfigPath = join(projectPath, HERB_TSCONFIG_FILE)

  if (!existsSync(tsconfigPath) || existsSync(herbTsconfigPath)) return false
  if (readFileSync(tsconfigPath, "utf-8").includes(CONTENT_MAPPER_PACKAGE)) return false

  if (!installedTypeScriptVersions(projectPath).some(supportsContentMappers)) return false

  const config = {
    extends: `./${TSCONFIG_FILE}`,
    compilerOptions: { noEmit: true },
    contentMappers: [{ package: CONTENT_MAPPER_PACKAGE }],
    files: [],
    include: ["**/*.html.erb", "**/*.html.herb"],
  }

  writeFileSync(herbTsconfigPath, JSON.stringify(config, null, 2) + "\n", "utf-8")

  return true
}
