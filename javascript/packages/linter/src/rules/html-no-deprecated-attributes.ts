import { ParserRule } from "../types.js"
import { ElementStackVisitor, attributeNameLocation } from "../utils/rule-utils.js"
import { suggestReplacement } from "../utils/deprecated-attribute-suggestions.js"

import {
  MATHML_HTML_INTEGRATION_POINT_ENCODINGS,
  MATHML_TEXT_INTEGRATION_POINTS,
  SVG_HTML_INTEGRATION_POINTS,
  getAttributeName,
  getHTMLAttribute,
  getHTMLElement,
  getMathMLAttribute,
  getMathMLElement,
  getSVGAttribute,
  getSVGElement,
} from "@herb-tools/core"

import type { UnboundLintOffense, LintContext, FullRuleConfig } from "../types.js"
import type { ERBOpenTagNode, HTMLAttributeInfo, HTMLAttributeNode, HTMLOpenTagNode, ParseResult, ParserOptions } from "@herb-tools/core"

export type Vocabulary = "html" | "svg" | "mathml"

const ELEMENT_LOOKUPS = {
  html: getHTMLElement,
  svg: getSVGElement,
  mathml: getMathMLElement,
}

const ATTRIBUTE_LOOKUPS = {
  html: getHTMLAttribute,
  svg: getSVGAttribute,
  mathml: getMathMLAttribute,
}

const REMOVE = "Remove it, it has no replacement."
const CSS_FLOAT = "Use the CSS `float` or `vertical-align` property instead."
const DATA_BINDING = "Populate the element with JavaScript instead."
const LINK_TO_DESCRIPTION = "Link to the description with an `<a>` element instead."
const USE_ID = "Use the `id` attribute instead."
const EMBEDDED_DATA = "Use the `data` and `type` attributes instead."
const IMAGE_MAP = "Use an `<img>` element for the image map instead."

const ARIA_REPLACEMENTS: Record<string, string> = {
  "aria-dropeffect": REMOVE,
  "aria-grabbed": REMOVE,
}

/**
 * The advice for each deprecated attribute. An `element[attribute]` key takes precedence over
 * the one for the attribute alone.
 */
export const DEPRECATED_ATTRIBUTE_REPLACEMENTS: Record<Vocabulary, Record<string, string>> = {
  html: {
    ...ARIA_REPLACEMENTS,
    "abbr": "Use a `<th>` if the cell is a header, or remove the attribute otherwise.",
    "accept": "Set `accept` on the file `<input>` elements instead.",
    "align": "Use the CSS `text-align` property instead.",
    "alink": "Use the CSS `:active` pseudo-class instead.",
    "allowpaymentrequest": "Use `allow=\"payment\"` instead.",
    "allowtransparency": REMOVE,
    "allowusermedia": "Use `allow=\"camera; microphone\"` instead.",
    "archive": EMBEDDED_DATA,
    "attributionsrc": REMOVE,
    "autosave": REMOVE,
    "axis": "Use the `scope` attribute instead.",
    "background": "Use the CSS `background-image` property instead.",
    "bgcolor": "Use the CSS `background-color` property instead.",
    "border": "Use the CSS `border` property instead.",
    "bordercolor": "Use the CSS `border-color` property instead.",
    "bottommargin": "Use the CSS `margin-bottom` property instead.",
    "browsingtopics": REMOVE,
    "caption[align]": "Use the CSS `caption-side` or `text-align` property instead.",
    "cellpadding": "Set the CSS `padding` property on the cells instead.",
    "cellspacing": "Use the CSS `border-spacing` property instead.",
    "char": REMOVE,
    "charoff": REMOVE,
    "charset": "Set the encoding in the `Content-Type` header of the linked resource instead.",
    "classid": EMBEDDED_DATA,
    "clear": "Use the CSS `clear` property instead.",
    "code": EMBEDDED_DATA,
    "codebase": EMBEDDED_DATA,
    "codetype": EMBEDDED_DATA,
    "col[align]": "Set the CSS `text-align` property on the cells instead.",
    "col[valign]": "Set the CSS `vertical-align` property on the cells instead.",
    "colgroup[align]": "Set the CSS `text-align` property on the cells instead.",
    "colgroup[valign]": "Set the CSS `vertical-align` property on the cells instead.",
    "color": "Use the CSS `color` property instead.",
    "compact": "Set the spacing with CSS instead.",
    "contextmenu": "Handle the `contextmenu` event with JavaScript instead.",
    "coords": "Use an `<area>` element for the image map instead.",
    "datafld": DATA_BINDING,
    "dataformatas": DATA_BINDING,
    "datapagesize": REMOVE,
    "datasrc": DATA_BINDING,
    "declare": "Repeat the `<object>` element wherever it is used instead.",
    "dropzone": "Handle the `dragover` and `drop` events with JavaScript instead.",
    "embed[align]": CSS_FLOAT,
    "event": "Use `addEventListener` instead.",
    "for": "Use `addEventListener` instead.",
    "frame": "Use the CSS `border` property instead.",
    "frameborder": "Use the CSS `border` property instead.",
    "framespacing": "Use the CSS `border` property instead.",
    "height": "Use the CSS `height` property instead.",
    "hr[align]": "Use the CSS `margin` property instead.",
    "hreflang": REMOVE,
    "hspace": "Use the CSS `margin` property instead.",
    "iframe[align]": CSS_FLOAT,
    "img[align]": CSS_FLOAT,
    "incremental": REMOVE,
    "input[align]": CSS_FLOAT,
    "ismap": REMOVE,
    "label": REMOVE,
    "language": "Remove it, scripts are JavaScript by default.",
    "leftmargin": "Use the CSS `margin-left` property instead.",
    "legend[align]": "Use the CSS `justify-self` property instead.",
    "link": "Use the CSS `:link` pseudo-class instead.",
    "longdesc": LINK_TO_DESCRIPTION,
    "lowsrc": "Use a progressive image in `src` instead.",
    "manifest": "Use a service worker instead.",
    "marginheight": "Use the CSS `margin` property on the `<body>` of the page instead.",
    "marginwidth": "Use the CSS `margin` property on the `<body>` of the page instead.",
    "methods": REMOVE,
    "moz-opaque": "Pass `{ alpha: false }` to `getContext()` instead.",
    "mozallowfullscreen": "Use the `allowfullscreen` attribute instead.",
    "name": USE_ID,
    "nohref": "Leave out the `href` attribute instead.",
    "noshade": "Use the CSS `border` property instead.",
    "nowrap": "Set the CSS `white-space` property to `nowrap` instead.",
    "object[align]": CSS_FLOAT,
    "profile": REMOVE,
    "results": REMOVE,
    "rev": "Use the `rel` attribute with the opposite term instead.",
    "rightmargin": "Use the CSS `margin-right` property instead.",
    "rules": "Set the CSS `border` property on the cells instead.",
    "scheme": "Make the format part of the `content` value instead.",
    "scope": "Use a `<th>` element for header cells instead.",
    "script[charset]": "Remove it, scripts have to be encoded as UTF-8.",
    "scrolling": "Use the CSS `overflow` property in the embedded page instead.",
    "seamless": REMOVE,
    "shape": "Use an `<area>` element for the image map instead.",
    "size": "Use the CSS `height` property instead.",
    "sortable": REMOVE,
    "standby": REMOVE,
    "style[type]": "Remove it, styles are CSS by default.",
    "summary": "Describe the table in a `<caption>` instead.",
    "table[align]": "Use the CSS `margin` property instead.",
    "target": REMOVE,
    "text": "Use the CSS `color` property instead.",
    "topmargin": "Use the CSS `margin-top` property instead.",
    "type": REMOVE,
    "li[type]": "Use the CSS `list-style-type` property instead.",
    "ul[type]": "Use the CSS `list-style-type` property instead.",
    "typemustmatch": REMOVE,
    "urn": "Use the `href` attribute instead.",
    "usemap": IMAGE_MAP,
    "valign": "Use the CSS `vertical-align` property instead.",
    "version": REMOVE,
    "vlink": "Use the CSS `:visited` pseudo-class instead.",
    "vspace": "Use the CSS `margin` property instead.",
    "webkitallowfullscreen": "Use the `allowfullscreen` attribute instead.",
    "width": "Use the CSS `width` property instead.",
  },
  svg: {
    ...ARIA_REPLACEMENTS,
    "baseProfile": REMOVE,
    "clip": "Use the `clip-path` attribute instead.",
    "filterRes": REMOVE,
    "glyph-orientation-horizontal": REMOVE,
    "glyph-orientation-vertical": "Use the CSS `text-orientation` property instead.",
    "kernelUnitLength": REMOVE,
    "requiredFeatures": REMOVE,
    "version": REMOVE,
    "viewTarget": REMOVE,
    "xlink:actuate": REMOVE,
    "xlink:arcrole": REMOVE,
    "xlink:href": "Use the `href` attribute instead.",
    "xlink:role": REMOVE,
    "xlink:show": "Use the `target` attribute instead.",
    "xlink:title": "Use a `<title>` child element instead.",
    "xlink:type": REMOVE,
    "xml:lang": "Use the `lang` attribute instead.",
    "xml:space": "Use the CSS `white-space` property instead.",
    "zoomAndPan": REMOVE,
  },
  mathml: {
    ...ARIA_REPLACEMENTS,
    "background": "Use the CSS `background-color` property instead.",
    "color": "Use the CSS `color` property instead.",
    "denomalign": REMOVE,
    "fontsize": "Use the CSS `font-size` property instead.",
    "fontstyle": "Use the CSS `font-style` property instead.",
    "fontweight": "Use the CSS `font-weight` property instead.",
    "href": "Put the link around the `<math>` element instead.",
    "lquote": "Write the quotes in the content instead.",
    "mathbackground": "Use the CSS `background-color` property instead.",
    "mathcolor": "Use the CSS `color` property instead.",
    "mathsize": "Use the CSS `font-size` property instead.",
    "numalign": REMOVE,
    "rquote": "Write the quotes in the content instead.",
    "subscriptshift": REMOVE,
    "superscriptshift": REMOVE,
  },
}

export function deprecatedAttributeReplacement(vocabulary: Vocabulary, tagName: string, attributeName: string): string | null {
  const replacements = DEPRECATED_ATTRIBUTE_REPLACEMENTS[vocabulary]

  return replacements[`${tagName.toLowerCase()}[${attributeName}]`] ?? replacements[attributeName] ?? null
}

function elementVocabulary(tagName: string, surrounding: Vocabulary): Vocabulary {
  if (tagName === "svg") return "svg"
  if (tagName === "math" && surrounding === "html") return "mathml"

  return surrounding
}

function contentVocabulary(tagName: string, own: Vocabulary): Vocabulary {
  if (own === "svg" && SVG_HTML_INTEGRATION_POINTS.has(tagName)) return "html"
  if (own === "mathml" && MATHML_TEXT_INTEGRATION_POINTS.has(tagName)) return "html"
  if (own === "mathml" && MATHML_HTML_INTEGRATION_POINT_ENCODINGS.has(tagName)) return "html"

  return own
}

function vocabularyInside(ancestors: string[]): Vocabulary {
  return ancestors.reduce<Vocabulary>((surrounding, tagName) => contentVocabulary(tagName, elementVocabulary(tagName, surrounding)), "html")
}

class NoDeprecatedAttributesVisitor extends ElementStackVisitor {
  private openTag: { node: HTMLOpenTagNode | ERBOpenTagNode, tagName: string, vocabulary: Vocabulary } | null = null

  visitHTMLOpenTagNode(node: HTMLOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitHTMLOpenTagNode(node))
  }

  visitERBOpenTagNode(node: ERBOpenTagNode): void {
    this.enterOpenTag(node, () => super.visitERBOpenTagNode(node))
  }

  visitHTMLAttributeNode(node: HTMLAttributeNode): void {
    this.checkAttribute(node)
    super.visitHTMLAttributeNode(node)
  }

  private enterOpenTag(node: HTMLOpenTagNode | ERBOpenTagNode, visitChildren: () => void): void {
    const surroundingTag = this.openTag
    const tagName = node.tag_name?.value
    const vocabulary = tagName ? this.vocabularyOf(tagName.toLowerCase()) : null

    this.openTag = tagName && vocabulary && !ELEMENT_LOOKUPS[vocabulary](tagName)?.isDeprecated ? { node, tagName, vocabulary } : null
    visitChildren()
    this.openTag = surroundingTag
  }

  /**
   * The vocabulary an element belongs to, or null when the places that render this file disagree.
   */
  private vocabularyOf(tagName: string): Vocabulary | null {
    const isOnStack = this.currentTagName === tagName
    const resolve = (ancestors: string[]) => elementVocabulary(tagName, vocabularyInside(isOnStack ? ancestors.slice(0, -1) : ancestors))

    const local = resolve(this.ancestorTagNames)

    for (const vocabulary of ["html", "svg", "mathml"] as const) {
      const { verdict } = this.placementAcrossCallers(ancestors => resolve(ancestors) === vocabulary)

      if (verdict === "always") return vocabulary
      if (verdict === "mixed") return null
    }

    return local
  }

  private checkAttribute(node: HTMLAttributeNode): void {
    if (!this.openTag) return

    const { node: openTag, tagName, vocabulary } = this.openTag
    const attributeName = getAttributeName(node, false)
    if (!attributeName) return

    const attribute = ATTRIBUTE_LOOKUPS[vocabulary](tagName, attributeName)
    if (!attribute?.isDeprecated || this.isScopedStyle(tagName, vocabulary, attribute)) return

    const replacement = suggestReplacement({ tagName, attributeName: attribute.name, attribute: node, openTag })
      ?? deprecatedAttributeReplacement(vocabulary, tagName, attribute.name)

    this.addOffense(
      [`The \`${attributeName}\` attribute is deprecated on \`<${tagName}>\`.`, replacement].filter(Boolean).join(" "),
      attributeNameLocation(node),
      undefined,
      undefined,
      ["deprecated"],
    )
  }

  private isScopedStyle(tagName: string, vocabulary: Vocabulary, attribute: HTMLAttributeInfo): boolean {
    return vocabulary === "html" && tagName.toLowerCase() === "style" && attribute.name === "scoped"
  }
}

export class HTMLNoDeprecatedAttributesRule extends ParserRule {
  static ruleName = "html-no-deprecated-attributes"
  static needsPartialCallerIndex = true
  static introducedIn = this.version("unreleased")
  static defaultEnabledIn = this.version("unreleased")

  get defaultConfig(): FullRuleConfig {
    return {
      enabled: true,
      severity: "error",
      exclude: ["**/*mailer*/**/*", "**/layouts/*mail*"],
    }
  }

  get parserOptions(): Partial<ParserOptions> {
    return {
      action_view_helpers: true,
    }
  }

  check(result: ParseResult, context?: Partial<LintContext>): UnboundLintOffense[] {
    const visitor = new NoDeprecatedAttributesVisitor(this.ruleName, context)

    visitor.visit(result.value)

    return visitor.offenses
  }
}
