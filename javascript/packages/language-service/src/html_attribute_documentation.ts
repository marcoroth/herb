import type { HTMLAttributeInfo } from "@herb-tools/core"

export function code(values: string[]): string {
  const spelled = values.map(value => `\`${value}\``)

  return spelled.length <= 1 ? spelled.join("") : `${spelled.slice(0, -1).join(", ")} and ${spelled[spelled.length - 1]}`
}

export function htmlAttributeDocumentation(tagName: string, attribute: HTMLAttributeInfo, replacement = attribute.replacement): string {
  const lines = [`**${attribute.name}** · \`<${tagName}>\` attribute`, "", attribute.description]

  if (attribute.isDeprecated) lines.push("", `**Obsolete.** ${replacement ?? "Avoid it in new markup."}`)
  if (attribute.isExperimental) lines.push("", "**Experimental.** Browser support is limited and it may still change.")
  if (attribute.type === "boolean") lines.push("", "On whenever the attribute is present, whatever its value.")
  if (attribute.valueDescription) lines.push("", `Accepts ${attribute.valueDescription}.`)
  if (attribute.type === "number") lines.push("", "Accepts a number.")
  if (attribute.type === "enum") lines.push("", `Accepts ${code(attribute.values.filter(value => value !== ""))}.`)
  if (attribute.suggestions.length > 0) lines.push("", `Common values are ${code(attribute.suggestions.filter(value => value !== ""))}.`)

  if (attribute.docs) lines.push("", `[MDN Reference](${attribute.docs})`)

  return lines.join("\n")
}
