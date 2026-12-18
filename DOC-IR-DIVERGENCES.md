# Doc-IR spike divergence report

Companion to DOC-IR-DESIGN.md. Produced by the validation harness
(`test/doc-ir/harness/`), which formats every input captured from a full
formatter test-suite run with both printers and compares the results.

Snapshot: 2026-12-18, upstream base `475b02e4`. This file describes only the
current state; the history of earlier measurements is in git.

Engine code: `javascript/packages/formatter/src/doc-ir/`, reached through
`DocIREngine` in `src/engines/`. Both engines ship side by side behind
`formatter.printer` / `--printer doc-ir`, default `classic`, so nothing below
changes anyone's output until the default flips. Promoting an engine is a
change to `DEFAULT_ENGINE` in `src/engines/index.ts` and nothing else.
`--compare` prints these divergences for a real project.

## Reproduce

```sh
cd javascript/packages/formatter

# 1. Capture the corpus (instruments Formatter.format during the full suite).
#    The capture appends, so delete an old corpus file first.
CORPUS_FILE=/tmp/corpus.jsonl yarn vitest run --config vitest.corpus.config.ts

# 2. Replay both printers and write the report
RUN_DOC_IR_HARNESS=1 CORPUS_FILE=/tmp/corpus.jsonl REPORT_FILE=/tmp/report.json \
  yarn vitest run test/doc-ir/harness/replay-harness.test.ts
```

The report keeps 60 samples per category by default. Set
`SAMPLE_CAP=Infinity` to keep all of them; the per-category counts below were
made that way.

## Summary

| Metric | Value |
| --- | --- |
| Corpus (unique inputs) | 1372 |
| Compared (parse ok, not scaffold/ignored) | 1254 |
| **Exact match with the classic engine** | **1126 (89.8%)** |
| Exact + blank-line-policy-only diffs | 1134 (90.4%) |
| Blank-line-only diffs (§A) | 8 |
| Layout-only diffs (same content, different line breaks) | 20 |
| Content diffs | 100 |
| Engine crashes | 0 |
| **Idempotency failures** (format∘format ≠ format) | **0 / 1254** |
| Reparse-structure diffs, Doc-IR | 150 |
| Reparse-structure diffs, classic engine | 173 |
| **Doc-IR-only reparse diffs** | **14** (12 §P, 1 §E block bodies, 1 unrelated) |
| Corpus wall-time, classic / Doc-IR | 289ms / 232ms |
| Inputs with an overlong line, classic / Doc-IR | 94 / 90 |

Measured on 381 real templates in a production Rails application, formatted
with both engines: 227 byte-identical (59.6%), 5 blank-line-only, 49
layout-only, 100 content diffs, 0 crashes, 0 idempotency failures. Real
Tailwind-heavy templates diverge considerably more than this corpus does, so
both numbers are worth reading.

How to read it:

- **Spike-only reparse diffs** is the regression signal: inputs where the
  spike changes the parsed structure and the classic printer does not. Of the
  fourteen, twelve are §P, one is the block-element half of §E and one is
  unrelated to either.
- **Reparse-structure diffs** that both printers share are whitespace at
  block boundaries (`</p>.` → `</p>\n.`), a normalization both perform.
- **The exact-match rate** moves with the corpus and says little alone.

Where the diffs come from. Layout-only and blank-only are complete counts;
the content column is the 60-sample cap the report writes, so it shows the
distribution and not the totals.

These counts were taken at the 1101-exact state, before the merge with main
brought #2911 and #3012 and before §P was implemented. They are kept because
the distribution still holds, but the totals no longer match the table above.

| Section | Content (76) | Layout-only (20) | Blank-only (8) |
| --- | --- | --- | --- |
| §C Control flow and blocks authored on one line | 41 | 11 | 3 |
| §B `herb:disable` placement | 14 | 1 | 1 |
| §L Whitespace at inline-element edges | 11 | 1 | |
| §E Inline body kept glued, block body broken | 8 | | |
| §I Multi-line attribute values | 2 | | |
| §A Classic blank-line counts | | | 4 |
| §N ERB comment bodies | | 3 | |
| §M Multi-line inline elements joined | | 4 | |

Every remaining divergence belongs to a category this report already argues
for. §C is the largest by a wide margin, at 41 of the 76 content diffs counting
its attribute form, after the element half of it was matched.

The 2026-12-18 pass closed every mechanical divergence it could find: the
blank-line policy (§A), directive comments (#2985), own-line comments (§N, §M),
both the indent-independent and the open-tag halves of §E,
whitespace-preserving classes (§U), control-flow text filling (§V), every part
of §S, §T, §W, §X, §Y, §Z, and the element half of §C. What survives is policy
only, the §B and §L choices, the block-element half of §E and the control-flow
half of §C. No Doc-IR defect is left open.

The complete classification above comes from replaying with every sample kept
and bucketing the result:

```bash
RUN_DOC_IR_HARNESS=1 SAMPLE_CAP=Infinity CORPUS_FILE=... REPORT_FILE=... \
  yarn vitest run test/doc-ir/harness/replay-harness.test.ts
```

## Intentional divergence categories

### A. Blank lines: ~~preserve-only~~ **matched (2026-12-18)**

Previously the largest category: the Doc-IR engine preserved authored blank
lines and never inserted any, while the classic engine inserts them between
multi-line siblings, around multi-line control flow and at tag-group
boundaries. That rewrote the blank-line structure of most templates, which is
why it needed arbitration before the default could flip.

It no longer diverges. The Doc-IR lowering now constructs the same
`SpacingAnalyzer` the classic engine uses, supplying the `nodeIsMultiline` map
it depends on from the lowered Docs (`docForcesBreak` plus a width check)
instead of from a render that has not happened yet. One rule set now serves
both engines, so an upstream change to spacing reaches Doc-IR without a port.

Two properties of that map matter and are easy to get wrong:

- It must count **width-driven** breaks, not only forced ones. Keyed on forced
  breaks alone, a sibling that fits on its authored line reads as single-line
  on pass one and multi-line on pass two, which costs idempotency.
- Its indent must count **every indented body**, control flow included. Tag
  nesting alone under-reports inside `<% ... %>` blocks and reintroduces the
  same non-idempotency.

8 blank-line-only diffs remain. Five of them are one shape, and measuring it
settles whether they are a Doc-IR gap. Feeding the classic engine the same
input with a growing number of authored blank lines gives:

| authored blank lines | classic keeps | Doc-IR keeps |
| --- | --- | --- |
| 1 | 1 | 1 |
| 2 | **2** | 1 |
| 3 | 1 | 1 |
| 4 | 1 | 1 |
| 6 | 1 | 1 |
| 10 | 1 | 1 |

Two is the only count the classic engine passes through. Adding a blank line
to the source, going from two to three, *removes* one from its output. The
behavior is stable under reformatting, so it is not an idempotency failure, but
it is not a rule either, and matching it means reproducing an off-by-one.
Doc-IR normalizes every count above one to a single blank line. These five are
therefore left as they are.

The remaining three are classic insertions, a blank line on each side of
`=begin`/`=end` delimiters and one after a hoisted `herb:disable all`, which
belong to the insertion policy this section describes.

One insertion the Doc-IR engine makes on its own survives: a blank line after
a doctype or XML declaration.

### B. `herb:disable` placement is structural

The spike lowers same-line `herb:disable` comments as `lineSuffix` docs: they
land at the end of whatever output line their anchor ends up on. Comments
authored on their own line stay there.

The classic printer moves them. In the corpus it pulls own-line comments onto
`<% end %>` and `</DIV>` lines, appends a comment after the closing tag of the
element it annotated (`<DIV> <%# herb:disable rule-one %>` →
`<DIV>Content.</DIV> <%# herb:disable rule-one %>`), reverses stacked comments,
and hoists repeated `herb:disable all` comments to the top of the document.

**Measured 2026-12-18.** The corpus holds 76 inputs with a `herb:disable`
comment. The engines differ on 16 of them. On **4 of those 16 the classic
engine is not idempotent**: formatting twice moves the comment again, and
stacked comments come back in a different order, because the placement is
recovered by searching the rendered output for `<tagname` and the first match
wins. The Doc-IR engine is idempotent on all 76.

Those 4 cannot be matched at all, in the strict sense: there is no single
classic output to match. The other 12 could be, by reproducing the search, at
the cost of the same instability. So §B is not a task left undone either.

**PR #2911 measured against this (2026-12-18).** That patch adds a third
substring-search layer to `findOutputLineForHerbDisable`. When the anchor is an
`HTMLElementNode` it prints the node's identity text and scans the output lines
for the whole string, first match wins, before the existing
`getSearchableContentForNode` search. Applied to the classic engine it is
correct and regression-free, holding the suite at 1691 passed, and it fixes the
reproduction in its own description.

It does not move this comparison. On all 1,205 compared inputs the metrics are
byte-identical with and without it, exact match, content diffs, layout-only
diffs and idempotency alike. Instrumenting the new branch explains why. Across
the 76 inputs carrying a `herb:disable` it fires 11 times, 5 of them returning
the line the existing search already returned and 6 skipped by the patch's own
`!anchorText.includes("\n")` guard. Tallying the anchor node types shows the
reason. Of those 76 inputs, 27 have an `HTMLOpenTagNode` anchor and return
from the earlier block before reaching the new code, 29 have `ERBContentNode`
anchors inside `if`, `unless`, `when` and `rescue`, and only 11 are element
anchors, the single shape the patch can see.

Three of the four failure shapes survive it, each confirmed by probe with the
patch applied. Two siblings whose printed text is identical still hand the
comment to the first. An anchor whose text is a substring of an earlier line
still loses to that line. An anchor whose source spans lines is skipped by the
guard and falls through to the original first-match search. The Doc-IR engine
is correct on all four with no patch, because the comment is a `lineSuffix`
attached during lowering and there is no search to misfire. #2911 therefore
retires one of the four shapes from the classic engine and leaves three, and
the 16 engine disagreements and 4 classic idempotency failures above are
unchanged by it.

### C. Control flow and blocks authored on one line stay inline

```erb
<%= tag.span do %>This should stay on one line<% end %>
classic: expands to 3 lines        spike: unchanged
```

Whether a construct breaks is decided by its authored line structure and by
width, not by node type. Most of these inputs are glued, such as
`<p>A<% if x %>b<% end %>!</p>` and
`<% 5.times do %>OK<% rescue %>ERR<% end %>`. There, the classic
printer's expansion adds whitespace that renders, and the spike's output does
not, so the spike is the one that keeps the rendering.

Control flow in attribute position (`<div <% if disabled? %> disabled <% end %>
…>`) is the same rule: the classic printer spreads it over three lines, the
spike keeps the authored line.

Conflicting specs that need arbitration (design §9.1):
- `test/html/text-content.test.ts` "ERB block tag with inline content should
  stay on one line" asserts the expanded output, with the TODO
  `// TODO: expect(result).toEqual(source)`. The spike implements the TODO.
- `test/erb/erb.test.ts` inline `link_to`/`for`/`while` specs expect
  expansion; the spike keeps the authored one-liner.

#### The element half is matched (2026-12-18)

§C is two rules, not one, and they are worth separating because only one of
them changes rendering.

The first is the containing element. The classic engine puts the body of a
block-level element on its own lines as soon as that body holds a control-flow
node, whatever the width and whatever the author wrote, while leaving the
control flow itself on one line inside:

```erb
<p>Hello<% if owner %> <%= owner.name %>'s dog<% end %>!</p>

<p>
  Hello<% if owner %> <%= owner.name %>'s dog<% end %>!
</p>
```

Doc-IR now does the same. `lowerElement` adds `!inline && hasControlFlowChild`
to `forceBreak`, and `lowerBlock` marks its own group `breakParent`, so an ERB
`do` block body also lands on its own line. The gate on `!inline` is what keeps
it safe. Breaking at the body boundary of a block-level element adds leading
and trailing whitespace that HTML collapses, so the rendering is unchanged;
doing the same inside an inline element would not be, which is why §L and §W
stay as they are.

| | before | element half matched |
| --- | --- | --- |
| Exact match | 1073 (89.0%) | **1082 (89.8%)** |
| Content diffs | 98 | **90** |
| Layout-only diffs | 26 | **25** |
| Idempotency failures | 0 | **0** |
| Doc-IR-only reparse diffs | 1 | 1 |

One honest cost. Shared reparse-structure diffs rise from 121 to 132, because
on 11 more inputs Doc-IR now changes the parsed structure the same way the
classic engine already did. The Doc-IR-only count, which is the regression
signal, stays at 1.

#### The control-flow half was measured and rejected

The second rule is the control-flow node's own body, which the classic engine
expands even when the author glued it. The lever is `mapBoundaryGap`, where a
control-flow body boundary lowers a glued gap to `""` and a space gap to
`line`. Returning `hardline` for both costs:

| | before | forcing expansion |
| --- | --- | --- |
| Exact match | 1073 (89.0%) | 1051 (87.2%) |
| Content diffs | 98 | 118 |
| Idempotency failures | 0 | **6** |
| Reparse-structure diffs | 121 | **189** |

Marking every control-flow group `breakParent`, the cleaner form of the same
idea, costs almost as much, taking exact match to 1065 and layout-only diffs to
34. Both make the match *worse*, and the reparse column says why. Forcing a
break at a glued boundary inside the control flow inserts whitespace that
renders, which is the #1729 bug family this design exists to remove. Gating
only the `isFlowItem` predicate instead moves a single input. Reproducing this
half means reintroducing the defect, so it stays a product decision and not an
outstanding task.

### E. Width covers the whole output line

The classic printer measures the open tag alone against `maxLineLength`, so
content after it can push the line past the limit. The spike measured the real
line, which made it break tags the classic printer leaves intact.

#### The open-tag half is matched (2026-12-18)

A `measureAlone` flag on `GroupDoc` makes the open-tag group fit against its
own width and ignore the rest of the line, which is the classic rule stated
directly in the IR. `printDocToString` passes an empty rest-of-line to `fits`
for such a group; nothing else in the algebra changes.

This matters for inline elements, whose body the spike cannot break anyway
(breaking a glued boundary there would render as a space). Before the change
the spike had no way to keep the whole thing on one line, so it exploded the
attribute list instead:

```erb
<span <% if true %> class="one" <% end %> another="attribute" final="one">Content</span>

classic, and the spike now (88 columns, open tag is 74):
<span <% if true %> class="one" <% end %> another="attribute" final="one">Content</span>

spike before (74, 37, 21, 14, 23 columns):
<span
  <% if true %> class="one" <% end %>
  another="attribute"
  final="one"
>Content</span>
```

Two corpus inputs moved from content diff to exact, 1096 to 1098, with
idempotency and the spike-only reparse count unchanged. On the real
application it is 224 identical to 227. The cost is two inputs that now carry
an overlong line, 88 to 90, which still leaves Doc-IR under the classic engine
at 94.

#### The block-element half is open

Where a block element's body *can* break, the spike still measures the real
line and breaks it:

```erb
<div id="test"<% if show_class %>class="visible"<% end %> data-value="123">Content</div>

classic (91 columns):
<div id="test" <% if show_class %> class="visible" <% end %> data-value="123">Content</div>

spike (78, 9, 6 columns):
<div id="test" <% if show_class %> class="visible" <% end %> data-value="123">
  Content
</div>
```

This input is the one spike-only reparse diff: the `<div>` text gains
whitespace at its edges, which a block element does not render. Matching the
classic engine here means letting a line run past the configured limit when the
body happens to be breakable, which is why it is left as a policy question and
not treated as a defect.

### I. Multi-line attribute values force one attribute per line

Decided (design §4). A value containing a newline (`data-content`,
`placeholder`) puts the open tag into one-attribute-per-line form. The
classic printer leaves the tag on one line with the newline in the middle of
the attribute list. The value text is preserved either way.

### K. A single glued comment body line keeps its indent

```html
source:        classic:        spike:
<div>          <div>           <div>
  <!--           <!--            <!--
    a -->              a-->        a-->
</div>         </div>          </div>
```

The classic printer measures a comment body's left edge without its last
line. When the only body line is also the last, it measures against column 0
and adds a level on every pass, so the shape is not idempotent. The spike
measures every non-blank body line, so `a` stays where it is. No corpus input
has this shape.

### L. Whitespace at inline-element edges is preserved

```erb
<div><span> <em>x</em> </span></div>
classic: <div><span><em>x</em></span></div>     spike: unchanged
```

The classic printer removes whitespace just inside an inline element, which
removes rendered spaces. The spike keeps it, as one space or a line break.
The same applies to `<span>\n  text\n  <em>x</em>\n</span>` and to a
`<span class="badge">` inside a paragraph.

Since §W was fixed this category absorbed three inputs that used to read as a
§W structural break. An inline body the author wrote across lines now stays on
one line in both engines, and the only remaining difference is the one space
Doc-IR keeps at each inline edge. Matching the classic engine here means
deleting whitespace that renders, so it stays a policy choice.

### M. Multi-line inline elements are joined when they fit (layout-only)

```erb
<nav>                                  spike:
  <a href="/events" class="underline">   <nav>
    All events                             <a href="/events" class="underline"> All events </a>
  </a>                                   </nav>
</nav>
```

Inline elements are laid out by width; their authored line breaks are
whitespace, which collapses to one space when the element fits. The classic
printer keeps the authored lines. Both render the same.

### N. ERB comments (layout-only)

A single-line ERB comment followed by text joins the text's fill in the spike
(`<%# … %> Some text that wraps…`); the classic printer puts the comment on a
line of its own. An empty multi-line comment `<%#\n\n%>` becomes `<%# %>`
(spike) or `<%#  %>` (classic).

## Known defects of the spike

These are not decisions. None of them makes invalid Ruby, and only §U changes
rendering.

### S. Line structure inside ERB tags, **fixed (2026-12-18)**

The spike trims a tag's code and re-emits it, so authored line structure
inside a tag is partly lost:

- ~~`<%=` or `<%` alone on its line is collapsed onto the first code line~~
  **Fixed.** A tag whose content opens with a newline now lowers to
  `group([open, indent([hardline, …body]), hardline, close])`, so the engine
  supplies the indentation. Closed 5 diffs.
- ~~After a heredoc terminator, the spike puts `%>` in column 0~~ **Fixed.**
  That newline was inside literal text, where `literalline` suppresses
  re-indentation by design. Carrying it as a `hardline` instead lets the
  engine indent `%>` to the tag's level. Closed 2 diffs.
- Since #2632, the parser splits a tag that both continues and closes a block
  (`<% else\n  y\nend %>`) into two nodes. The classic printer prints them as
  two tags, `<% else\n  y %>` and `<% end %>`; the spike joins them into one
  tag, `<% else\n  y  end %>` (6 inputs).

- ~~A tag that both continues and closes a block is joined into one~~
  **Fixed.** Since #2632 each half carries only one delimiter: the `else` node
  has `tag_opening` and no `tag_closing`, the `end` node the reverse. Doc-IR
  concatenated them into `<% else\n  y  end %>`. It now supplies the missing
  delimiter, and a half with no opening delimiter starts its own line, which
  is the two tags the classic printer emits. Closed 6 diffs, the first
  movement in the content column.

### T. Author-expanded tags collapsed inside a glued run, **fixed (2026-12-18)**

An inline element glued to a sibling was flattened to a literal string before
it entered the text flow, so no break inside it survived. `renderFlat` renders
at `Number.MAX_SAFE_INTEGER`, which meant an element whose flat form ran past
the limit had no way back:

```erb
<label>
  <%= icon %><input
    type="search"
    name="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  >
</label>

classic, and the spike now, keep the authored form; the spike before produced:
  <%= icon %><input type="search" name="aaaaaaaa…">
```

Flattening is right where it came from, a long inline element inside prose,
which the classic engine also treats as one unbreakable atom. It is wrong at a
glued boundary, where only the boundary has to stay glued and the element's
insides are free. The two cases arrive through different call sites, so the
merge path now passes `atomize` only when the open tag was authored on a single
line, which is the condition the classic engine preserves.

Three corpus inputs moved from content diff to exact, 1098 to 1101, with
idempotency, the spike-only reparse count, the overlong-line counts and the
real-application figures all unchanged. Gating on width instead of on the call
site was measured first and was worse (1095), because it also unflattened long
inline elements inside prose, which the classic engine keeps on one line.

### U. Whitespace-preserving classes ignored, **fixed (2026-12-18)**

The classic printer keeps the content of elements with the Tailwind classes
`whitespace-pre`, `whitespace-pre-wrap` and `whitespace-pre-line` verbatim.
The spike formats their children normally:

```erb
<div class="whitespace-pre">           spike:
  <span>  a   b  </span>                <div class="whitespace-pre">
</div>                                     <span> a b </span>
                                         </div>
```

Under `whitespace-pre` and `whitespace-pre-wrap` the removed spaces rendered,
so this changed the page.

`isContentPreserving` did detect the element; the loss happened one level down.
`lowerPreservedBody` re-printed a nested element through the full lowering,
which normalized its text as well as its tags. The classic printer normalizes
only the tags, so `class='x'` becomes `class="x"` while everything between the
tags stays exactly as authored. Doc-IR now does the same, recursively, through
`preservedChildSource`.

### V. Text inside control-flow bodies not filled, **fixed (2026-12-18)**

Text runs are filled only in element bodies. Inside an `if` or a block, each
space-separated item gets its own line:

```erb
<% if x %>                    spike:   <% if x %>
  Label <%= a %> : value                 Label
<% end %>                                <%= a %>
                                         : value
                                       <% end %>
```

The rendering was the same, but the classic printer keeps the line. Text-flow
runs were gated on `mode === "element"`; they now run for control-flow bodies
too, which closed 11 layout-only diffs and cost nothing elsewhere.

### W. Inline siblings without text between them were broken apart, **fixed (2026-12-18)**

`<div><span><em>a</em> <em>b</em></span></div>` (44 columns) used to become

```erb
<div>
  <span><em>a</em>
    <em>b</em></span>
</div>
```

Two inline elements with only a space between them are not a fill run, so they
were joined as block parts with a hard line break. The rendering was the same,
but the line fits and should have stayed as authored.

Two earlier candidate fixes were measured first and both lost overall, which is
worth keeping on record because both are the obvious things to try:

| | before | drop `hasText` | all-atomic runs flow |
| --- | --- | --- | --- |
| Exact match | **1073** | 1034 | 1054 |
| Content diffs | 98 | 100 | **94** |
| Layout-only diffs | **26** | 62 | 47 |
| Idempotency failures | **0** | 1 | 1 |

(Measured against the 1073 baseline, before the §C element half landed.)

Both widen the fill-run test, which moves wrap points across many more inputs
than it fixes. The fix that works is a group decision and not a fill-run
decision, so it sits in the two places a group is formed. `lowerChildrenAtDepth`
computes `allInlineSiblings`, true when every sibling in an element body is
text, an ERB leaf or an inline element with no blank gap between them, and
`blockSeparator` then emits `line` instead of `hardline` for those, so the
enclosing group decides by width. `lowerElement` adds `singleInlineChild` to
`collapseEligible`, so a block element holding one glued inline child is no
longer force-broken by its authored line structure.

Exact match goes from 1082 to 1083 and content diffs from 90 to 89, with
idempotency and the Doc-IR-only reparse count unchanged. The small movement
understates it, because the bodies authored across lines still differ from the
classic engine by the §L edge space:

```erb
<div><span>
  <em>a</em>
  <em>b</em>
</span></div>

classic: <div><span><em>a</em> <em>b</em></span></div>
Doc-IR:  <div><span> <em>a</em> <em>b</em> </span></div>
```

The structural defect is gone in all four of the shapes this section used to
cover, including `<label>` bodies holding only ERB outputs. What is left on
three of them is one space at each inline edge, which is §L and not this
defect, so they are counted there now.

### X. Blank lines inserted at a glued boundary, **fixed (2026-12-18)**

```erb
<dd><%= count %><% unless overridden %><sup>*</sup><% end %></dd>
```

At `maxLineLength: 40` this body does not fit, so Doc-IR broke it, and
`SpacingAnalyzer.shouldAddSpacingBetweenSiblings` then asked for a blank line
between the two siblings:

```erb
<dd>
  <%= count %>

  <% unless overridden %><sup>*</sup><% end %>
</dd>
```

The author glued those two siblings, so both the break and the blank line add
whitespace that renders. This was the #1729 family reappearing through the
shared spacing rules, and the default width hides it, which is why it only
showed up in a corpus entry carrying a narrower one.

`blockSeparator` now answers a glued gap between non-block parts with `""`
before it consults the blank-line rule. Order matters here and was the whole
bug: the blank-line branch ran first, so a guard added after it never saw
these inputs. Two narrower attempts are worth recording as dead ends. Gating
`insertsBlankLine` on a line-breaking gap, at the call site or inside the
method, fixes nothing and costs 5 idempotency failures, because the blank it
suppresses on the first pass reappears on the second once the gap has become a
real newline. Answering `""` for every glued gap, block elements included,
holds idempotency but takes exact match from 1083 down to 1078.

The fix as shipped takes exact match from 1083 to 1087 and content diffs from
89 to 85, with idempotency and both reparse counts unchanged.

### Y. A content-preserving open tag ignored its own body's width, **fixed (2026-12-18)**

```erb
<pre class="heading compact spacing break-word" style="white-space: pre-wrap;"><a href="…">…</a></pre>
```

The open tag is 76 columns, so it fits, and Doc-IR kept it flat. The classic
engine wraps it, because the preserved body sits on the same output line and
pushes that line well past the limit. Wrapping the attributes of a
content-preserving element does not touch the preserved body, so this was a
Doc-IR shortfall and not the §E policy question.

The flat-open check now measures `flatOpen.length` plus the first line of the
preserved body. One guard matters. The width budget only applies when the open
tag carries more than one attribute, so that wrapping has attributes to split.
Without that guard a single-attribute tag wraps its one `class` value instead,
which puts newlines inside the attribute value and shows up as a Doc-IR-only
reparse diff:

```erb
<span class="flex items-center whitespace-pre-line text-sm truncate">  some   spaced   text  </span>
```

Unscoped, that takes exact match to 1089 but Doc-IR-only reparse diffs from 1
to 2. Scoped to multi-attribute tags it reaches 1091 with the signal back at 1.

### Z. Author-expanded ERB tags holding one line of Ruby, **fixed (2026-12-18)**

```erb
<%=
  title %>
```

§S taught the lowerer to keep an ERB tag the author expanded, which is what
heredocs and multi-line Ruby need. The check was whether the content starts
with a newline, which also caught tags whose Ruby is a single line. The classic
engine collapses those to `<%= title %>`, and there is no multi-line structure
to preserve, so `authorExpandedERBTag` now returns null when the dedented body
is one line and the tag renders the ordinary way.

Exact match goes from 1091 to 1096 and layout-only diffs from 25 to 20, with
content diffs, idempotency and both reparse counts unchanged. This also covers
the single-line forms carrying a trailing Ruby comment, where the collapsed
output matches the classic engine byte for byte.

### P. Elements marked `herb:formatter ignore:content`, **mostly fixed (2026-12-18)**

`<%# herb:formatter ignore:content %>` arrived on main in #3012 after this
branch forked. The Doc-IR engine did not implement it, so it reformatted bodies
the directive exists to leave alone. That was the largest single correctness
problem the merge exposed: of the eighteen Doc-IR-only reparse diffs measured
right after merging, sixteen were this.

`LowerOptions` now takes a `preservedBodies` map, `lowerElement` emits a marked
element's body with `literalText`, and both `DocIREngine` and the replay harness
build the map with `readPreservedBodies`. Bodies are now byte-exact. That moved
1105 exact to 1123 and 120 content diffs to 103.

The layout around the body took a second change. A preserved body is content,
not a layout decision, so it should drive neither the width calculation nor
break propagation. `widthExempt` is a doc node that layout prints but never
measures, and `propagateBreaks` does not descend into it, so the literal
newlines of a preserved body no longer force every ancestor group to break.
Flattening had to be skipped as well for any element containing a preserved
body, because `renderFlat` otherwise baked the body back into a measured
string, which is the same trap as §T.

Of the two, stopping break propagation is what paid. Together they moved 1123
exact to 1126 and 103 content diffs to 100.

Twelve directive-bearing inputs still diverge, and inspecting them shows the
residue is not all layout. The `herb:disable` comment moves across the
preserved boundary:

```erb
<p>Some text <span id="a"><%# herb:disable html-tag-name-lowercase %><em><%# herb:formatter ignore:content %>
A
   B  <%=x%>
</em></span> more</p>

classic keeps the disable comment before `<em>`; Doc-IR emits
<em><%# herb:formatter ignore:content %> <%# herb:disable html-tag-name-lowercase %>
```

That is §B's `lineSuffix` placement interacting with preservation, a separate
defect from the layout one, and it only became visible once the bodies
themselves were correct.

## Other limitations

- `HTMLConditionalElementNode` (an element with conditional open *and* close
  tags) has a basic lowering, only smoke-tested against the corpus.
- Class-value wrapping uses the true remaining width at the value's indent,
  not the classic printer's `maxLineLength − indent − 6`, so tokens sometimes
  wrap one word later. Matching it exactly would be possible.
- Rewriters, CLI and LSP sit behind the `Formatter.format()` seam (design §8).

## Shipping status

The two engines ship side by side today. `classic` is the default and is
untouched by this work, so no existing output changes. `doc-ir` is marked
experimental on the engine itself and reached through `formatter.printer` or
`--printer doc-ir`.

What is settled:

- The output matches on 89.8% of the corpus and 59.6% of a real application's
  templates, with zero crashes and zero idempotency failures on both.
- Doc-IR changes the reparsed structure in fewer places than the classic
  engine (150 against 173), though fourteen of those are not shared, which §P
  has to bring back down.
- The blank-line policy (§A), previously the largest divergence, now matches,
  and both engines read one rule set.

What still needs a decision before the default can flip:

1. **§C, control flow authored on one source line.** Still the largest single
   category, though its element half now matches. What is left is the
   control-flow node's own body. The classic engine expands it, which removes
   authored newlines that render as spaces; Doc-IR keeps the authored line,
   which is what fixes #609 and #1729. Two fixtures encode the classic
   behavior and contradict the whitespace-preservation targets:
   `text-content.test.ts` (already TODO-marked) and the inline `link_to`/loop
   expansions in `test/erb/erb.test.ts`.
2. **§B, `herb:disable` placement.** Doc-IR attaches the comment structurally
   through `lineSuffix`; the classic engine finds the line by substring search
   over its own output, which misplaces the comment when a tag name repeats.
3. **§E, block-element bodies, and §L**, where the classic output changes
   rendered whitespace or exceeds the width limit and Doc-IR does not. The
   open-tag half of §E now matches; what is left is the one case where a block
   body is breakable and matching the classic engine means overrunning the
   configured width.

Each of these is a case where matching the classic engine means reproducing
behavior that is either rendering-changing or not a formatting fixpoint, so
they are offered as fixes and not closed as gaps. Every defect this report
once listed on the Doc-IR side (§S, §T, §U, §V, §W, §X, §Y, §Z) is fixed, and
§P is mostly fixed. Besides the three policy questions above, the open Doc-IR
work is §P's residue, which is what the Doc-IR-only reparse count of 14
measures: some parent-flow cases and the `herb:disable` relocation across a
preserved boundary.

Doc-IR also produced fewer overlong lines than the classic engine when last
measured, 90 inputs and 149 lines against 94 and 156, with four inputs
overrunning the width where the classic engine does not, all four a documented
consequence of §C or §L. That audit predates the merge with main and wants
re-running.
