# Doc-IR spike — divergence report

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
| Corpus (unique inputs) | 1323 |
| Compared (parse ok, not scaffold/ignored) | 1205 |
| **Exact match with the classic engine** | **1073 (89.0%)** |
| Exact + blank-line-policy-only diffs | 1081 (89.7%) |
| Blank-line-only diffs (§A) | 8 |
| Layout-only diffs (same content, different line breaks) | 26 |
| Content diffs | 98 |
| Engine crashes | 0 |
| **Idempotency failures** (format∘format ≠ format) | **0 / 1205** |
| Reparse-structure diffs — Doc-IR | 115 |
| Reparse-structure diffs — classic engine | 166 |
| **Doc-IR-only reparse diffs** | **1** (§E, deliberate) |
| Corpus wall-time — classic / Doc-IR | 232ms / 182ms |

Measured on 381 real templates in a production Rails application, formatted
with both engines: 224 byte-identical (58.8%), 5 blank-line-only, 46
layout-only, 106 content diffs, 0 crashes, 0 idempotency failures. Real
Tailwind-heavy templates diverge considerably more than this corpus does, so
both numbers are worth reading.

How to read it:

- **Spike-only reparse diffs** is the regression signal: inputs where the
  spike changes the parsed structure and the classic printer does not. The
  one remaining is deliberate (§E).
- **Reparse-structure diffs** that both printers share are whitespace at
  block boundaries (`</p>.` → `</p>\n.`), a normalization both perform.
- **The exact-match rate** moves with the corpus and says little alone.

Where the diffs come from. Layout-only and blank-only are complete counts;
the content column is the 60-sample cap the report writes, so it shows the
distribution and not the totals.

| Section | Content (of 60 sampled) | Layout-only (of 25) | Blank-only (of 8) |
| --- | --- | --- | --- |
| §C Authored-inline control flow | 34 | 23 | 2 |
| §B `herb:disable` placement | 12 | 1 | 1 |
| §E Whole-line width | 3 | 6 | |
| §W Inline siblings broken apart (defect) | 1 | | |
| Unclassified | 7 | 2 | 3 |

§C alone is over half of everything that remains, in both buckets. The
2026-12-18 pass closed every mechanical divergence it could: the blank-line
policy (§A), directive comments (#2985), own-line comments (§N, §M), the
indent-independent half of §E, whitespace-preserving classes (§U) and
control-flow text filling (§V) and every part of §S. What survives is the §C
and §B policy choices,
and one recorded defect whose fix costs more than it buys (§W).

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

7 blank-line-only diffs remain, all where the authored source carries two or
more blank lines in a position the classic engine normalizes differently.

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

**Matching the classic engine here was measured and rejected (2026-12-18).**
The lever is `mapBoundaryGap`: a control-flow body boundary lowers a glued gap
to `""` and a space gap to `line`, which is what keeps the authored line.
Returning `hardline` for both, so the body always expands the way the classic
engine does, costs:

| | before | forcing expansion |
| --- | --- | --- |
| Exact match | 1073 (89.0%) | 1051 (87.2%) |
| Content diffs | 98 | 118 |
| Idempotency failures | 0 | **6** |
| Reparse-structure diffs | 121 | **189** |

It makes the match *worse*, not better, and the reparse column says why: forcing
a break at a glued boundary inserts whitespace that renders, which is the
#1729 bug family this design exists to remove. Gating only the
`isFlowItem` predicate instead moves a single input, so §C is not one decision
point either. Reproducing it means reintroducing the defect, so it stays a
product decision and not an outstanding task.

### E. Width covers the whole output line

The classic printer measures the open tag alone against `maxLineLength`, so
content after it can push the line past the limit; among the content diffs,
13 classic outputs have lines of 82 to 233 columns where the spike's are
shorter. The spike measures the real line:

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
whitespace at its edges, which a block element does not render.

For inline elements, the spike never breaks a glued boundary, because a
newline there would render as a space. It breaks the attributes instead and
keeps `>Link</a>` glued. The classic printer breaks the body there, so
`<a …>Link</a>` and `<button …>Button</button>` gain rendered spaces around
the text.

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

### S. Line structure inside ERB tags — **fixed (2026-12-18)**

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

### U. Whitespace-preserving classes ignored — **fixed (2026-12-18)**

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

### V. Text inside control-flow bodies not filled — **fixed (2026-12-18)**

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

### W. Inline siblings without text between them are broken apart

`<div><span><em>a</em> <em>b</em></span></div>` (44 columns) becomes

```erb
<div>
  <span><em>a</em>
    <em>b</em></span>
</div>
```

Two inline elements with only a space between them are not a fill run, so
they are joined as block parts, with a hard line break. The rendering is the
same, but the line fits and should stay as authored.

This family is larger than one input: several of the diffs left unclassified in
the table above are the same shape, including `<span>` and `<label>` bodies
holding only inline atoms or only ERB outputs, which the classic engine joins
onto one line.

Both candidate fixes were measured on 2026-12-18 and both lose overall:

| | current | drop `hasText` | all-atomic runs flow |
| --- | --- | --- | --- |
| Exact match | **1073** | 1034 | 1054 |
| Content diffs | 98 | 100 | **94** |
| Layout-only diffs | **26** | 62 | 47 |
| Idempotency failures | **0** | 1 | 1 |

The narrower rule, admitting a run whose items are all inline atoms, is the
better of the two and does cut content diffs, but it moves wrap points across
many more inputs than it fixes and still costs idempotency. Fixing this
properly means joining such a body only when the whole element fits, which is
a group decision rather than a fill-run decision, so it belongs in
`lowerElement` and not in the flow-run test.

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

- The output matches on 87.1% of the corpus and 57.7% of a real application's
  templates, with zero crashes and zero idempotency failures on both.
- Doc-IR changes the reparsed structure in fewer places than the classic
  engine (115 against 166), and only one of those is not shared.
- The blank-line policy (§A), previously the largest divergence, now matches,
  and both engines read one rule set.

What still needs a decision before the default can flip:

1. **§C, control flow authored on one source line.** Over half of everything
   that remains. The classic engine expands it, which removes authored
   newlines that render as spaces; Doc-IR keeps the authored line, which is
   what fixes #609 and #1729. Two fixtures encode the classic behavior and
   contradict the whitespace-preservation targets: `text-content.test.ts`
   (already TODO-marked) and the inline `link_to`/loop expansions in
   `test/erb/erb.test.ts`.
2. **§B, `herb:disable` placement.** Doc-IR attaches the comment structurally
   through `lineSuffix`; the classic engine finds the line by substring search
   over its own output, which misplaces the comment when a tag name repeats.
3. **§E and §L**, where the classic output changes rendered whitespace or
   exceeds the width limit and Doc-IR does not.

Each of these is a case where matching the classic engine means reproducing
behavior that is either rendering-changing or not a formatting fixpoint, so
they are offered as fixes and not closed as gaps. The remaining defects (§S,
§U, §V, §W) are the opposite: real shortfalls in Doc-IR, listed above.
