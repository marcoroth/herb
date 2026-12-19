export const PARTIAL_EXTENSIONS = [
  ".html.erb",
  ".html.herb",
  ".erb",
  ".herb",
  ".turbo_stream.erb",
  ".turbo_stream.herb",
] as const

const EXTENSION_ALTERNATIVES = PARTIAL_EXTENSIONS.map(extension => extension.slice(1)).join(",")

export const TEMPLATE_GLOB_PATTERN = `*.{${EXTENSION_ALTERNATIVES}}`
export const PARTIAL_GLOB_PATTERN = `_${TEMPLATE_GLOB_PATTERN}`

const PARTIAL_PREFIX = "_"
const VARIANT_SEPARATOR = "+"

export const FORMATS: readonly string[] = ["html", "text", "js", "css", "xml", "json", "turbo_stream"]
const APPLICATION_DIRECTORY = "application"

export type PartialPaths = Map<string, string | string[]>

function normalize(path: string): string {
  const separated = path.replace(/\\/g, "/")

  let end = separated.length

  while (end > 0 && separated[end - 1] === "/") end--

  return separated.slice(0, end)
}

function basename(path: string): string {
  const index = path.lastIndexOf("/")

  return index === -1 ? path : path.slice(index + 1)
}

function dirname(path: string): string {
  const index = path.lastIndexOf("/")

  return index === -1 ? "." : path.slice(0, index) || "/"
}

function relativeToViewRoot(path: string, viewRoot: string): string | null {
  const normalizedPath = normalize(path)
  const normalizedRoot = normalize(viewRoot)

  if (normalizedRoot === "" || normalizedRoot === ".") return normalizedPath
  if (normalizedPath === normalizedRoot) return "."
  if (!normalizedPath.startsWith(`${normalizedRoot}/`)) return null

  return normalizedPath.slice(normalizedRoot.length + 1)
}

export function relativeToViewRoots(path: string, viewRoots: string[]): [number, string] | null {
  for (const [index, root] of viewRoots.entries()) {
    const relative = relativeToViewRoot(path, root)

    if (relative !== null) return [index, relative]
  }

  return null
}

export function partialNameForRoots(filePath: string, viewRoots: string[]): string | null {
  for (const root of viewRoots) {
    const name = partialNameForFile(filePath, root)

    if (name !== null) return name
  }

  return null
}

export function templateNameForRoots(filePath: string, viewRoots: string[]): string | null {
  for (const root of viewRoots) {
    const name = templateNameForFile(filePath, root)

    if (name !== null) return name
  }

  return null
}

export function rootIndexFor(filePath: string, viewRoots: string[]): number {
  return relativeToViewRoots(filePath, viewRoots)?.[0] ?? viewRoots.length
}

export function projectRelativePath(filePath: string, projectPath: string | undefined): string {
  if (!projectPath) return normalize(filePath)

  return relativeToViewRoot(filePath, projectPath) ?? normalize(filePath)
}

export function formatOf(filePath: string): string | null {
  const name = basename(normalize(filePath))
  const dot = name.indexOf(".")

  if (dot === -1) return null

  const extension = name.slice(dot)
  const stripped = extension.endsWith(".erb")
    ? extension.slice(0, -".erb".length)
    : extension.endsWith(".herb")
      ? extension.slice(0, -".herb".length)
      : null

  if (stripped === null) return null

  const segments = stripped.startsWith(".") ? stripped.slice(1) : stripped
  const last = segments.split(".").pop() ?? segments
  const format = last.split("+")[0] ?? last

  return FORMATS.includes(format) ? format : null
}

export function hasLocale(filePath: string): boolean {
  const name = basename(normalize(filePath))
  const dot = name.indexOf(".")

  if (dot === -1) return false

  const extension = name.slice(dot)
  const stripped = extension.endsWith(".erb")
    ? extension.slice(0, -".erb".length)
    : extension.endsWith(".herb")
      ? extension.slice(0, -".herb".length)
      : null

  if (stripped === null) return false

  const segments = (stripped.startsWith(".") ? stripped.slice(1) : stripped).split(".").filter(segment => segment !== "")
  const last = segments[segments.length - 1]
  const format = last === undefined ? undefined : (last.split("+")[0] ?? last)

  if (format !== undefined && FORMATS.includes(format)) segments.pop()

  return segments.length > 0
}

export function variantOf(filePath: string): string | null {
  const name = basename(normalize(filePath))
  const dot = name.indexOf(".")

  if (dot === -1) return null

  const extension = name.slice(dot)
  const stripped = extension.endsWith(".erb")
    ? extension.slice(0, -".erb".length)
    : extension.endsWith(".herb")
      ? extension.slice(0, -".herb".length)
      : null

  if (stripped === null) return null

  const plus = stripped.indexOf("+")

  if (plus === -1) return null

  const variant = stripped.slice(plus + 1)

  return variant === "" ? null : variant
}

export function withoutTemplateExtension(partialName: string): string {
  const matches = PARTIAL_EXTENSIONS.filter(extension => partialName.endsWith(extension))

  if (matches.length === 0) return partialName

  const longest = matches.reduce((best, extension) => (extension.length > best.length ? extension : best))

  return partialName.slice(0, -longest.length)
}

export function isTemplatePath(filePath: string): boolean {
  const name = basename(normalize(filePath))

  return PARTIAL_EXTENSIONS.some(extension => name.endsWith(extension))
}

export function isPartialPath(filePath: string): boolean {
  const name = basename(normalize(filePath))

  if (!name.startsWith(PARTIAL_PREFIX)) return false

  return PARTIAL_EXTENSIONS.some(extension => name.endsWith(extension))
}

export function partialNameForFile(filePath: string, viewRoot: string): string | null {
  const relative = relativeToViewRoot(filePath, viewRoot)

  if (relative === null || relative === ".") return null

  const directory = dirname(relative)
  const name = basename(relative)

  if (!name.startsWith(PARTIAL_PREFIX)) return null

  const withoutPrefix = name.slice(PARTIAL_PREFIX.length)
  const extension = withoutPrefix.indexOf(".")
  const withoutExtension = extension === -1 ? withoutPrefix : withoutPrefix.slice(0, extension)

  if (withoutExtension === "") return null

  return directory === "." ? withoutExtension : `${directory}/${withoutExtension}`
}

export const LAYOUTS_DIRECTORY = "layouts"
export const APPLICATION_LAYOUT = "application"
export const MAILER_LAYOUT = "mailer"
const MAILER_SUFFIX = "_mailer"

export function templateNameForFile(filePath: string, viewRoot: string): string | null {
  const relative = relativeToViewRoot(normalize(filePath), viewRoot)
  if (relative === null || relative === ".") return null

  const directory = dirname(relative)

  const name = basename(relative)
  if (name.startsWith(PARTIAL_PREFIX)) return null

  const extension = name.indexOf(".")

  const withoutExtension = extension === -1 ? name : name.slice(0, extension)
  if (withoutExtension === "") return null

  return directory === "." ? withoutExtension : `${directory}/${withoutExtension}`
}

export function layoutCandidatesForRoots(templateFile: string, viewRoots: string[]): string[] {
  for (const root of viewRoots) {
    const candidates = layoutCandidatesFor(templateFile, root)

    if (candidates.length > 0) return candidates
  }

  return []
}

export function layoutCandidatesFor(templateFile: string, viewRoot: string): string[] {
  const relative = relativeToViewRoot(normalize(templateFile), viewRoot)

  if (relative === null || relative === ".") return []
  if (basename(relative).startsWith(PARTIAL_PREFIX)) return []

  const directory = dirname(relative)

  if (directory === LAYOUTS_DIRECTORY || directory.startsWith(`${LAYOUTS_DIRECTORY}/`)) return []
  if (directory === "." || directory === "/") return [`${LAYOUTS_DIRECTORY}/${APPLICATION_LAYOUT}`]

  const segments = directory.split("/")
  const isMailer = segments[segments.length - 1].endsWith(MAILER_SUFFIX)
  const candidates: string[] = []

  while (segments.length > 0) {
    candidates.push(`${LAYOUTS_DIRECTORY}/${segments.join("/")}`)
    segments.pop()
  }

  candidates.push(`${LAYOUTS_DIRECTORY}/${isMailer ? MAILER_LAYOUT : APPLICATION_LAYOUT}`)

  return candidates
}

function pickForCaller(candidates: string | string[], sourceFile: string, viewRoots: string[]): string | null {
  if (!Array.isArray(candidates)) return candidates
  if (candidates.length === 0) return null

  const ranked = [...candidates].sort((left, right) => compareForCaller(left, right, sourceFile, viewRoots))

  return ranked[0] ?? null
}

export function compareRanks(left: number[], right: number[]): number {
  for (const [index, value] of left.entries()) {
    if (value !== right[index]) return value - right[index]
  }

  return 0
}

export function compareForCaller(left: string, right: string, sourceFile: string | undefined, viewRoots: string[]): number {
  const ranked = compareRanks(candidateRank(left, sourceFile, viewRoots), candidateRank(right, sourceFile, viewRoots))

  if (ranked !== 0) return ranked

  if (left === right) return 0

  return left < right ? -1 : 1
}

function formatRank(file: string, format: string): number {
  const candidate = formatOf(file)

  if (candidate === format) return 0

  return candidate === null ? 1 : 2
}

function variantRank(file: string, callerVariant: string | null): number {
  const candidate = templateVariant(file)

  if (callerVariant !== null && candidate === callerVariant) return 0

  return candidate === null ? 1 : 2
}

export function candidateRank(file: string, sourceFile: string | undefined, viewRoots: string[]): number[] {
  const callerFormat = sourceFile === undefined ? null : formatOf(sourceFile)
  const callerVariant = sourceFile === undefined ? null : templateVariant(sourceFile)
  const format = callerFormat === null ? templateRank(withoutVariant(file)) : formatRank(file, callerFormat)

  return [rootIndexFor(file, viewRoots), format, variantRank(file, callerVariant), hasLocale(file) ? 1 : 0]
}

export function formatCompatible(file: string, sourceFile: string | undefined): boolean {
  const callerFormat = sourceFile === undefined ? null : formatOf(sourceFile)

  if (callerFormat === null) return true

  const candidate = formatOf(file)

  return candidate === null || candidate === callerFormat
}

export function templateVariant(file: string | undefined): string | null {
  if (file === undefined) return null

  const base = basename(normalize(file))
  const start = base.indexOf(VARIANT_SEPARATOR)

  if (start === -1) return null

  const rest = base.slice(start + 1)
  const end = rest.indexOf(".")
  const variant = end === -1 ? rest : rest.slice(0, end)

  return variant === "" ? null : variant
}

export function templateRank(file: string): number {
  const base = basename(normalize(file))
  const dot = base.indexOf(".")

  if (dot === -1) return PARTIAL_EXTENSIONS.length

  const rank = PARTIAL_EXTENSIONS.indexOf(base.slice(dot) as (typeof PARTIAL_EXTENSIONS)[number])

  return rank === -1 ? PARTIAL_EXTENSIONS.length : rank
}

export function withoutVariant(file: string): string {
  const base = basename(normalize(file))
  const start = base.indexOf(VARIANT_SEPARATOR)

  if (start === -1) return base

  const end = base.indexOf(".", start)

  return end === -1 ? base.slice(0, start) : base.slice(0, start) + base.slice(end)
}

export function resolvePartial(
  partialName: string,
  sourceFile: string,
  index: PartialPaths,
  viewRoots: string[]
): string | null {
  partialName = withoutTemplateExtension(partialName)

  const exact = index.get(partialName)

  if (exact !== undefined) return pickForCaller(exact, sourceFile, viewRoots)

  const sourceDirectory = relativeToViewRoots(dirname(normalize(sourceFile)), viewRoots)?.[1] ?? null

  if (sourceDirectory !== null && sourceDirectory !== ".") {
    const relative = index.get(`${sourceDirectory}/${partialName}`)

    if (relative !== undefined) return pickForCaller(relative, sourceFile, viewRoots)
  }

  if (!partialName.includes("/")) {
    const application = index.get(`${APPLICATION_DIRECTORY}/${partialName}`)

    if (application !== undefined) return pickForCaller(application, sourceFile, viewRoots)
  }

  return null
}
