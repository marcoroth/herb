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

function firstTokenIndex(text: string, start: number): number {
  const [trivia] = text.slice(start).match(/^(?:\s|\/\/[^\n]*|\/\*[^]*?\*\/)*/)!

  return start + trivia.length
}

/**
 * Adds a reference to `tsconfig.herb.json` and keeps the comments and the formatting of the file.
 * Returns null for a file that already has `references`, since these have to be edited by hand.
 */
function addHerbReference(tsconfig: string): string | null {
  if (tsconfig.includes('"references"')) return null

  const openingBrace = firstTokenIndex(tsconfig, 0)

  if (tsconfig[openingBrace] !== "{") return null

  const reference = `"references": [{ "path": "./${HERB_TSCONFIG_FILE}" }]`
  const firstToken = firstTokenIndex(tsconfig, openingBrace + 1)
  const before = tsconfig.slice(0, firstToken)
  const after = tsconfig.slice(firstToken)

  if (after.startsWith("}")) return `${before.trimEnd()}\n  ${reference}\n${after}`
  if (!after.startsWith('"')) return null

  const [separator] = before.match(/\s*$/)!

  return `${before}${reference},${separator || " "}${after}`
}

export interface TypeScriptContentMapperSetup {
  /** Whether the `tsconfig.json` references the new config, which editors need to find it */
  referenced: boolean
}

/**
 * Creates a `tsconfig.herb.json` that type-checks the templates of a project with TypeScript 7.1 or later,
 * and references it in the `tsconfig.json`.
 *
 * The content mapper gets its own config, because `tsc` fails without `--runExternalCode` as soon as
 * the `tsconfig.json` of the project has one. A referenced config has to be a composite project that
 * is allowed to emit, so the options that prevent this are overridden.
 *
 * Returns null if the project doesn't need the file or already has it
 */
export function addTypeScriptContentMapper(projectPath: string): TypeScriptContentMapperSetup | null {
  const tsconfigPath = join(projectPath, TSCONFIG_FILE)
  const herbTsconfigPath = join(projectPath, HERB_TSCONFIG_FILE)

  if (!existsSync(tsconfigPath) || existsSync(herbTsconfigPath)) return null

  const tsconfig = readFileSync(tsconfigPath, "utf-8")

  if (tsconfig.includes(CONTENT_MAPPER_PACKAGE)) return null
  if (!installedTypeScriptVersions(projectPath).some(supportsContentMappers)) return null

  const config = {
    extends: `./${TSCONFIG_FILE}`,
    compilerOptions: {
      composite: true,
      declaration: true,
      incremental: true,
      noEmit: false,
      emitDeclarationOnly: true,
      rootDir: ".",
      outDir: "node_modules/.cache/herb",
      tsBuildInfoFile: "node_modules/.cache/herb/tsconfig.tsbuildinfo",
    },
    contentMappers: [{ package: CONTENT_MAPPER_PACKAGE }],
    files: [],
    include: ["**/*.html.erb", "**/*.html.herb"],
  }

  writeFileSync(herbTsconfigPath, JSON.stringify(config, null, 2) + "\n", "utf-8")

  const referencingTsconfig = addHerbReference(tsconfig)

  if (referencingTsconfig === null) return { referenced: false }

  writeFileSync(tsconfigPath, referencingTsconfig, "utf-8")

  return { referenced: true }
}
