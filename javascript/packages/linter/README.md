# Herb Linter

**Package**: [`@herb-tools/linter`](https://www.npmjs.com/package/@herb-tools/linter)

---

The Herb Linter provides comprehensive HTML+ERB validation with a set of configurable rules to enforce best practices and catch common errors.

## Installation

### Global Installation

:::code-group

```shell [npm]
npm install -g @herb-tools/linter
```

```shell [pnpm]
pnpm add -g @herb-tools/linter
```

```shell [yarn 1]
yarn global add @herb-tools/linter
```

```shell [yarn 4]
yarn dlx @herb-tools/linter template.html.erb
```

```shell [bun]
bun add -g @herb-tools/linter
```

:::

### One-time Usage
For occasional use without installing:
```bash
npx @herb-tools/linter template.html.erb
```

### Preview Releases

Want to try unreleased features? Use pkg.pr.new to run the linter from any commit or PR:

```bash
npx https://pkg.pr.new/@herb-tools/linter@{commit} template.html.erb
```

Replace `{commit}` with a commit SHA (e.g., `0d2eabe`) or branch name (e.g., `main`). Find available previews at [pkg.pr.new/~/marcoroth/herb](https://pkg.pr.new/~/marcoroth/herb).

### Project Installation

:::code-group

```shell [npm]
npm add -D @herb-tools/linter
```

```shell [pnpm]
pnpm add -D @herb-tools/linter
```

```shell [yarn]
yarn add -D @herb-tools/linter
```

```shell [bun]
bun add -D @herb-tools/linter
```

:::

After installing as a dev dependency, initialize the configuration:

:::code-group

```shell [npm]
npx herb-lint --init
```

```shell [pnpm]
pnpm herb-lint --init
```

```shell [yarn]
yarn herb-lint --init
```

```shell [bun]
bunx herb-lint --init
```

:::

Then add a lint NPM script to your `package.json`:
```json [package.json]
{
  "scripts": {
    "herb:lint": "herb-lint"
  }
}
```

Then run the scripts:

:::code-group

```shell [npm]
npm run herb:lint
```

```shell [pnpm]
pnpm herb:lint
```

```shell [yarn]
yarn herb:lint
```

```shell [bun]
bun run herb:lint
```

:::

## Usage

### Command Line

Basic usage:
```bash
npx @herb-tools/linter
npx @herb-tools/linter app/views/
npx @herb-tools/linter template.html.erb
npx @herb-tools/linter "**/*.rhtml"
npx @herb-tools/linter "**/*.xml.erb"
```

**Initialize configuration:**
```bash
# Create a .herb.yml configuration file
npx @herb-tools/linter --init
```

#### Options

**Output Format:**
```bash
# Use detailed output (default)
npx @herb-tools/linter template.html.erb --format detailed

# Use simple output format
npx @herb-tools/linter template.html.erb --simple
# or
npx @herb-tools/linter template.html.erb --format simple

# Use JSON output format
npx @herb-tools/linter template.html.erb --json
# or
npx @herb-tools/linter template.html.erb --format json

# Use GitHub Actions output format with detailed preview (default)
# (This is enabled automatically when the GITHUB_ACTIONS environment variable is set, unless JSON or JUnit is printed to stdout)
npx @herb-tools/linter template.html.erb --github

# Combine GitHub Actions output with simple format
npx @herb-tools/linter template.html.erb --format=simple --github

# Combine GitHub Actions output with detailed format (explicit)
npx @herb-tools/linter template.html.erb --format=detailed --github

# Use JUnit XML output format
npx @herb-tools/linter template.html.erb --format junit

# Print the detailed format and also write JUnit XML and JSON reports to files
npx @herb-tools/linter --format detailed --format junit --output-file herb-lint.xml --format json -o herb-lint.json
```

**Display Options:**
```bash
# Disable colored output
npx @herb-tools/linter template.html.erb --no-color

# Set syntax highlighting theme
npx @herb-tools/linter template.html.erb --theme github-dark

# Disable timing information
npx @herb-tools/linter template.html.erb --no-timing

# Disable line wrapping
npx @herb-tools/linter template.html.erb --no-wrap-lines

# Enable line truncation (mutually exclusive with line wrapping)
npx @herb-tools/linter template.html.erb --truncate-lines --no-wrap-lines

# Combine GitHub Actions annotations with different formats
npx @herb-tools/linter template.html.erb --format=simple --github

# Disable GitHub Actions annotations (even in GitHub Actions environment)
npx @herb-tools/linter template.html.erb --no-github
```

**Skipped Files:**

`herb-lint` skips files that don't match the configured file patterns. It exits with `1` when a glob matches only such files, for example `herb-lint 'views/**/*.erb'` in a project with plain `.erb` files and no matching `include` pattern. It also exits with `1` when any glob or directory you name has no matching files. Running `herb-lint` without arguments in a project without any templates exits with `0`. Naming only skipped files by their path exits with `0`, because [git hooks](https://herb-tools.dev/integrations/git-hooks) pass the paths of all staged files.

**Exit Behavior:** <Badge type="info" text="v0.8.7+" />

By default, the linter exits with code `1` only when errors are present. The `--fail-level` option allows you to control this behavior for CI/CD pipelines where you want stricter enforcement. Valid values are: `error` (default), `warning`, `info`, `hint`.

Exit with error code when warnings or higher are present:
```bash
npx @herb-tools/linter template.html.erb --fail-level warning
```

Exit with error code when info diagnostics or higher are present:
```bash
npx @herb-tools/linter template.html.erb --fail-level info
```

Exit with error code when any diagnostic (including hints) is present:
```bash
npx @herb-tools/linter template.html.erb --fail-level hint
```

This can also be configured in `.herb.yml`:
```yaml [.herb.yml]
linter:
  failLevel: warning
```

The CLI flag takes precedence over the configuration file.

**Reported Severities:** <Badge type="info" text="^0.11.0" />

By default, every offense is reported. The `--log-level` option keeps low-severity noise out of the output and out of GitHub Actions annotations, which is useful on large codebases where `hint` and `info` offenses would otherwise drown out the ones you care about.

Only report errors, hiding warnings, info and hints:
```bash
npx @herb-tools/linter template.html.erb --log-level error
```

Only report warnings and errors:
```bash
npx @herb-tools/linter template.html.erb --log-level warning
```

Offenses below the level are still counted: they show up in the summary, they still count towards `--fail-level`, and they still show up in your editor. Only the individual reports (and CI annotations) are omitted.

This can also be configured in `.herb.yml`:
```yaml [.herb.yml]
linter:
  logLevel: warning
```

The CLI flag takes precedence over the configuration file.

**Running Specific Rules:** <Badge type="info" text="^0.10.3" />

Only run a single rule:
```bash
npx @herb-tools/linter --only html-img-require-alt
```

Only run multiple rules (comma-separated):
```bash
npx @herb-tools/linter --only html-img-require-alt,html-tag-name-lowercase
```

The flag can also be passed multiple times:
```bash
npx @herb-tools/linter --only html-img-require-alt --only html-tag-name-lowercase
```

Combine it with `--fix` to only autocorrect a specific rule:
```bash
npx @herb-tools/linter --fix --only html-tag-name-lowercase
```

The `--only` option runs exactly the given rules, whatever their `enabled` state in `.herb.yml`. This means rules are run even if they are:

- disabled via `enabled: false`
- not enabled by default
- skipped because they were introduced after the `version` in your `.herb.yml`

This is useful for rolling out a single rule across a codebase, or for checking what a rule would report before enabling it in `.herb.yml`.

Everything else still applies: which files get linted is unchanged, rule-level `only`, `include` and `exclude` patterns still decide which of those files a rule runs on, severity overrides from `.herb.yml` are respected, and offenses suppressed with `<%# herb:disable %>` comments stay suppressed (use `--ignore-disable-comments` to report them anyway).

Passing an unknown rule name exits with an error, so typos won't silently lint nothing.

**Running Every Rule:** <Badge type="info" text="^0.10.3" />

Run every available rule, regardless of how it is configured:
```bash
npx @herb-tools/linter --all-rules
```

`--all-rules` is the counterpart to `--only`: instead of narrowing the run down to a set of rules, it widens it to all of them. The same parts of the rule configuration in `.herb.yml` are ignored, so rules are run even if they are:

- disabled via `enabled: false`
- not enabled by default
- skipped because they were introduced after the `version` in your `.herb.yml`

This is useful for seeing everything Herb could report about a codebase, without changing `.herb.yml` first.

Just like with `--only`, everything else still applies: which files get linted is unchanged, rule-level path patterns are respected, severity overrides from `.herb.yml` are respected, and offenses suppressed with `<%# herb:disable %>` comments stay suppressed (use `--ignore-disable-comments` to report them anyway).

Since the two flags pull in opposite directions, `--all-rules` and `--only` can't be combined.

**Skipping Cross-File Analysis**

By default, Herb builds a partial index and a render graph for the project, even when you lint a single template. Use `--no-cross-file` to skip that work and lint each selected file independently.

```bash
npx @herb-tools/linter --no-cross-file app/views/posts/_card.html.erb
```

For example, `html-no-nested-links` still reports a link inside another link in the same template. It skips the case where the outer link is in a template that renders the partial. A caller can also provide context that would prevent a diagnostic, so results may differ from a full run. Without a render graph, `html-tag-name-lowercase` leaves SVG names like `linearGradient` alone, because the enclosing `<svg>` may be in a caller.

Since rules that read the partial index or render graph may be missing offenses, Herb skips the checks for unnecessary `herb:disable` comments and out-of-date counts for those rules. Each of their file-scoped counts still suppresses up to that many offenses, even if fewer are visible. Comments for the other rules are checked as usual.

You can't combine `--no-cross-file` with `--update-disable-counts`, `--upgrade` or `--disable-failing`, since each of them writes a decision based on the offenses it finds.

Without the flag, Herb still only builds the indexes when an enabled rule needs them, so `--only html-no-duplicate-ids` skips that work on its own.

When combined with `--fix-unsafely`, the `erb-strict-locals-required` fix can only infer locals from the partial itself. Review the declaration for any additional locals passed by callers.

**Enabling Rules**

Some rules are disabled by default. Use `--enable` to turn them on in your `.herb.yml`:

```bash
# Enable a single rule
npx @herb-tools/linter --enable html-no-title-attribute

# Enable multiple rules
npx @herb-tools/linter --enable html-no-title-attribute,html-no-style-elements
```

This writes `enabled: true` for each rule and keeps the rest of the file as it is, including comments. If your project doesn't have a `.herb.yml` yet, Herb creates one, like `--init` does. The command only updates the configuration and doesn't lint any files. If a rule name isn't recognized, Herb lists the rules that are currently disabled in your project.

**Disabling Rules**

Use `--disable` to write `enabled: false` for one or more rules in `.herb.yml`:

```bash
npx @herb-tools/linter --disable html-no-title-attribute,html-no-style-elements
```

Like `--enable`, it accepts comma-separated names and can be passed multiple times. Use `--config-file` to choose the config file. Herb creates it if it is missing.

**Autofix:**

Automatically fix auto-correctable offenses:
```bash
npx @herb-tools/linter --fix
```

Also apply unsafe auto-fixes (implies `--fix`):
```bash
npx @herb-tools/linter --fix-unsafely
```

The `--fix` flag automatically corrects offenses that have safe, deterministic fixes (like formatting issues). The `--fix-unsafely` flag additionally applies fixes that may change code behavior or require manual review after application.

**Safe fixes** (`--fix`):
- Formatting corrections (whitespace, quotes, trailing newlines)
- Syntax normalization (tag casing, attribute formatting)

**Unsafe fixes** (`--fix-unsafely`):
- Changes that may alter runtime behavior
- Insertions that require manual completion (e.g., adding empty strict locals declarations)

::: warning
Always review changes made by `--fix-unsafely` before committing. These fixes are intentionally separated because they may require additional manual adjustments.
:::

Corrections are previewed automatically while a run has at most 20 correctable offenses, so most runs show them without being asked. Past that the diffs would crowd out the offenses themselves, and a tip points at the flag instead:

```bash
npx @herb-tools/linter --show-fix-diff
```

Each correctable offense is followed by a syntax-highlighted diff of the correction, with the characters that would actually change picked out. Nothing is written to disk, the heading names the flag that would apply it:

```
        Running --fix would correct this to:

        app/views/gems/index.html.erb

              2 │   <img src="a.png">
          -   3 │   <span class='card'>Hello</span>
          +     │   <span class="card">Hello</span>
              4 │ </div>
```

Offenses that need `--fix-unsafely` say so instead, so the heading always names the flag that applies. `--show-fix-diff` has no effect on `--json` output.

**Help and Version:**
```bash
# Show help
npx @herb-tools/linter --help

# Show version information
npx @herb-tools/linter --version
```

#### GitHub Actions Output Format

The linter supports GitHub Actions annotation format with the `--github` flag, which can be combined with `--format=simple` or `--format=detailed`. The `--github` flag adds GitHub Actions annotations that GitHub can parse to create inline annotations in pull requests, while also showing the regular format output for local debugging.

::: tip Tip: Running in GitHub Actions
When the `GITHUB_ACTIONS` environment variable is set (as in GitHub Actions), GitHub Actions annotations are enabled by default, unless JSON or JUnit is printed to stdout. You can disable them with `--no-github` if needed.
:::

```bash
# GitHub Actions annotations + detailed format (default)
npx @herb-tools/linter --github

# GitHub Actions annotations + simple format (minimal local output)
npx @herb-tools/linter --format=simple --github
```

**Example: `--github` (GitHub annotations + detailed format)**
```
::error file=template.html.erb,line=3,col=3,title=html-img-require-alt • @herb-tools/linter@0.12.0::Missing required `alt` attribute on `<img>` tag [html-img-require-alt]%0A%0A%0Atemplate.html.erb:3:3%0A%0A      1 │ <div>%0A      2 │   <span>Test content</span>%0A  →   3 │   <img src="test.jpg">%0A        │    ~~~%0A      4 │ </div>%0A

[error] Missing required `alt` attribute on `<img>` tag [html-img-require-alt]

template.html.erb:3:3

      1 │ <div>
      2 │   <span>Test content</span>
  →   3 │   <img src="test.jpg">
        │    ~~~
      4 │ </div>
```

**Example: `--format=simple --github` (GitHub annotations + simple format)**
```
::error file=template.html.erb,line=3,col=3,title=html-img-require-alt • @herb-tools/linter@0.12.0::Missing required `alt` attribute on `<img>` tag [html-img-require-alt]%0A%0A%0Atemplate.html.erb:3:3%0A%0A      1 │ <div>%0A      2 │   <span>Test content</span>%0A  →   3 │   <img src="test.jpg">%0A        │    ~~~%0A      4 │ </div>%0A

template.html.erb:
  3:3 ✗ Missing required `alt` attribute on `<img>` tag [html-img-require-alt]
```

The GitHub Actions annotations include:
- **Embedded plain-text code previews** (with `%0A` for newlines) that GitHub renders in PR comments
- **`title` property** showing the rule code and linter version for better traceability
- **Full error context** for debugging directly in GitHub's UI

The regular format output provides colorful syntax highlighting for local terminal debugging.

This approach is ideal for CI/CD workflows as it provides both GitHub integration and local debugging:

```yaml [.github/workflows/herb.yml]
name: Herb Lint
on: [push, pull_request]

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run Herb Linter
        run: npx @herb-tools/linter
```

#### JSON Output Format

The linter supports structured JSON output with the `--json` flag, useful for programmatic consumption:

```bash
npx @herb-tools/linter template.html.erb --json
```

<details>
<summary>Example output:</summary>

```json
{
  "offenses": [
    {
      "filename": "template.html.erb",
      "message": "File must end with trailing newline",
      "location": {
        "start": { "line": 1, "column": 21 },
        "end": { "line": 1, "column": 22 }
      },
      "severity": "error",
      "code": "erb-require-trailing-newline",
      "source": "Herb Linter"
    }
  ],
  "summary": {
    "filesChecked": 1,
    "filesWithOffenses": 1,
    "totalErrors": 1,
    "totalWarnings": 0,
    "totalOffenses": 1,
    "ruleCount": 21
  },
  "timing": {
    "startTime": "2025-08-14T16:00:48.845Z",
    "duration": 27
  },
  "completed": true,
  "clean": false,
  "message": null
}
```

</details>

JSON output fields:
- `offenses`: Array of linting offenses with location and severity
- `summary`: Statistics about the linting run (`null` on errors)
- `timing`: Timing information with ISO timestamp (`null` with `--no-timing`)
- `completed`: Whether the linter ran successfully on files
- `clean`: Whether there were no offenses (`null` when `completed=false`)
- `message`: Error or informational message (`null` on success)

#### JUnit XML Output Format <Badge type="info" text="v0.11.1+" />

The linter can report offenses as JUnit XML with `--format junit`, so CI systems that understand test reports (like Buildkite Test Engine, GitLab, or Jenkins) can show them as test failures.

Every linted file becomes a `<testsuite>`, and every reported offense becomes a separate `<testcase>` with the file as its `classname` and `rule:line:column` as its `name`. When the same rule reports multiple offenses at the same location, subsequent names get `#2`, `#3`, and so on to keep them distinct. For example, two missing `alt` attributes produce two testcases, each with its own location and message. Files without reported offenses get a single passing testcase. Fixing an offense removes its testcase instead of turning it green, and moving an offense changes its testcase name. The format reports individual lint results and does not track stable test histories.

File paths are relative to the project root, so reports do not depend on the checkout directory or whether you pass an absolute or relative input path.

A testcase fails when its offense meets the `--fail-level`; reported offenses below it are listed in `<system-out>` of a passing testcase. The failure count is the number of offenses meeting the fail level. Those offenses are included even when `--log-level` hides them; other offenses follow `--log-level`. A separate error, such as failing to write an output file, can still make the command exit with an error even when the lint report contains no failures.

The `<failure>` body contains the message once, followed by the location, source frame, and documentation link. There is no `message` attribute. This keeps the explanation visible in GitLab, which reads only the body, without duplicating it in Buildkite Test Engine, which reads both. When source is available, diagnostic details include a plain-text source frame with two lines of surrounding context and an underline marking the offense, so CI tools can show the relevant HTML without opening the job log. Source text is XML-escaped, and frames are not wrapped or truncated to the terminal width. If source cannot be read, the report still includes the diagnostic's location and message.

A run that stops before linting, such as an invalid configuration, a pattern without matching files, or an unknown rule passed to `--only`, reports the message as a single erroring testcase. A run with nothing to lint, such as a disabled linter or an excluded file, reports a single skipped testcase.

Some importers have limits worth knowing about. Buildkite Test Engine rejects files with more than 5,000 test results, so lint large codebases in several runs, such as one per directory, and upload each report. CircleCI miscounts testcases that contain `<system-out>`, so pass a `--log-level` equal to the `--fail-level` (for example `--log-level error`) to keep the report to offenses that fail the run.

<details>
<summary>Abbreviated example output (source frames omitted):</summary>

```xml
<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="herb-lint" tests="3" failures="2" errors="0" time="0.312">
  <testsuite name="app/views/home.html.erb" tests="3" failures="2" errors="0" skipped="0" time="0">
    <testcase classname="app/views/home.html.erb" name="html-img-require-alt:3:3" file="app/views/home.html.erb" line="3" time="0">
      <system-out>[warning] Missing required `alt` attribute on `&lt;img&gt;` tag. (html-img-require-alt)

app/views/home.html.erb:3:3</system-out>
    </testcase>
    <testcase classname="app/views/home.html.erb" name="html-tag-name-lowercase:2:3" file="app/views/home.html.erb" line="2" time="0">
      <failure type="error">Opening tag name `&lt;SPAN&gt;` should be lowercase. Use `&lt;span&gt;` instead.

app/views/home.html.erb:2:3

https://herb-tools.dev/linter/rules/html-tag-name-lowercase</failure>
    </testcase>
    <testcase classname="app/views/home.html.erb" name="html-tag-name-lowercase:2:22" file="app/views/home.html.erb" line="2" time="0">
      <failure type="error">Closing tag name `&lt;/SPAN&gt;` should be lowercase. Use `&lt;/span&gt;` instead.

app/views/home.html.erb:2:22

https://herb-tools.dev/linter/rules/html-tag-name-lowercase</failure>
    </testcase>
  </testsuite>
</testsuites>
```

</details>

#### Multiple Outputs <Badge type="info" text="v0.11.1+" />

`--format` can be passed multiple times to produce several outputs from a single run. `--output-file <path>` (or `-o <path>`) writes the structured format (`json` or `junit`) right before it to a file instead of stdout.

This makes it possible to keep readable output in your CI logs while also producing machine-readable reports as artifacts:

```bash
npx @herb-tools/linter --format detailed --format junit -o tmp/herb-lint.xml --format json -o tmp/herb-lint.json
```

Only one format is printed. If several are left without an `--output-file`, `--json` wins over `--simple`, which wins over the last `--format`. When every format goes to a file, stdout only gets GitHub Actions annotations, if they're enabled.

Missing parent directories of an output file are created. If a file can't be written, the error is printed to stderr and `herb-lint` exits with an error, while the other outputs are still produced.

Output files are written even when the run stops before linting, for example because of an invalid configuration, a pattern without matching files, an excluded file, or an unknown rule passed to `--only`. A CI step that uploads the report always finds one explaining what happened. `--json` on stdout reports these cases as JSON too, instead of printing a message to stderr.

### Disabling Rules Inline <Badge type="info" text="v0.8.0+" />

You can disable linting rules for specific lines using inline comments. This is useful when you need to allow certain code that would otherwise trigger a linting offense.

#### Disabling a Single Rule

Add a comment at the end of the line with `herb:disable` followed by the rule name:

```erb
<DIV>test</DIV> <%# herb:disable html-tag-name-lowercase %>
```

#### Disabling Multiple Rules

You can disable multiple rules on the same line by separating rule names with commas:

```erb
<DIV id='test' class="<%= "hello" %>">test</DIV> <%# herb:disable html-tag-name-lowercase, html-attribute-double-quotes %>
```

#### Disabling All Rules

To disable all linting rules for a specific line, use `all`:

```erb
<DIV id='test' class="<%= "hello" %>">test</DIV> <%# herb:disable all %>
```

::: warning Important
Inline disable comments only affect the line they appear on, except in tags that span several lines. Otherwise, each line that needs linting disabled must have its own disable comment.
:::

#### Disabling Rules in Multi-Line Tags

You can't place a comment on a line inside a multi-line ERB tag. For an offense inside an ERB tag or an HTML open tag that spans several lines, you can also put the comment on the first or last line of that tag:

```erb
<%= text_field_tag :query, nil,
  class: "search",
  autofocus: true
%> <%# herb:disable a11y-no-autofocus-attribute %>

<div <%# herb:disable html-no-title-attribute %>
  class="card"
  title="Details"
>
  Content
</div>
```

The comment then covers every offense of the listed rules inside that tag. It doesn't cover the content of the element.

### Disabling Linting for Entire Files <Badge type="info" text="v0.8.2+" />

You can disable linting for an entire file by adding the `ignore` directive anywhere in your template:

```erb
<%# herb:linter ignore %>
```

**Example:**

:::code-group
```erb [ignored.html.erb]
<%# herb:linter ignore %>

<DIV>
  <SPAN>This entire file will not be linted</SPAN>
</DIV>
```

```erb [regular.html.erb]
<DIV>
  <SPAN>This entire file will be linted</SPAN>
</DIV>
```
:::

::: warning Important
The `<%# herb:linter ignore %>` directive must be an exact match. Extra text or spacing will prevent it from working.
:::

### File-scoped counter suppression <Badge type="info" text="v0.11.0+" />

For files with many pre-existing offenses that you plan to fix over time, `herb:disable` accepts an optional per-rule count (or `all`) that baselines the current number of offenses of a single rule without silencing new offenses of the same rule elsewhere in the file.

```erb
<%# herb:disable html-tag-name-lowercase 3 %>

<DIV></DIV>
<DIV></DIV>
<DIV></DIV>
```

The first three `html-tag-name-lowercase` offenses in this file are suppressed. If a fourth is introduced it will be reported, and the linter will also raise `herb-disable-comment-out-of-date` so the count and the file stay in sync as you fix offenses.

You can mix line-scoped and file-scoped entries in a single comment:

```erb
<%# herb:disable rule-a, rule-b 3, rule-c all %>
```

`rule-a` is line-scoped (existing behavior); `rule-b` has a file-scoped count; `rule-c` is fully waived for the file.

#### Semantics

Given `N` = the count on a file-scoped entry and `E` = the number of offenses of that rule in the file (after line-scoped `herb:disable` filtering):

| Case              | Behavior                                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| `N == E`          | All `E` offenses are suppressed.                                                                      |
| `N > E`           | Every offense is still reported; `herb-disable-comment-out-of-date` reports the drift (autofix updates `N`). |
| `0 < N < E`       | The first `N` offenses are suppressed; `herb-disable-comment-out-of-date` reports the drift (autofix updates `N`). |
| `N > 0`, `E == 0` | `herb-disable-comment-out-of-date` fires with the "remove the count" variant.                        |
| `N == 0`, `E == 0`| No offense; no drift.                                                                                 |
| `all`             | All offenses are suppressed; drift is never reported.                                                 |

File-scoped entries must reference a known rule name and can only appear once per rule per file. Malformed entries, unknown rule names, and duplicates within one comment are reported by the existing herb-disable meta-rules:

- `herb-disable-comment-malformed`
- `herb-disable-comment-valid-rule-name`
- `herb-disable-comment-no-duplicate-rules`
- `herb-disable-comment-out-of-date`

#### Updating counts

To bulk-refresh file-scoped counts after a large refactor, run the linter with `--update-disable-counts`. This applies the `herb-disable-comment-out-of-date` autofix across your project, updating each entry to match the current offense count (and dropping entries whose actual count is zero):

```bash
npx @herb-tools/linter --update-disable-counts
```

#### Ignoring counts

To report all offenses regardless of file-scoped counts, pass `--ignore-disable-comments`. It disables both line-scoped and file-scoped suppression:

```bash
npx @herb-tools/linter --ignore-disable-comments
```

::: tip
Prefer plain line-scoped `herb:disable` comments when you have a small number of intentional exceptions. Use a file-scoped count when you want to baseline a large number of offenses in a file and drive the count down over time without silencing new offenses. Use `all` when you want to permanently waive a rule for a file.
:::

## Configuration

Create a `.herb.yml` file in your project root to configure the linter:

```bash
npx @herb-tools/linter --init
```

### Basic Configuration

```yaml [.herb.yml]
linter:
  enabled: true

  # # Exit with error code when diagnostics of this severity or higher are present
  # # Valid values: error (default), warning, info, hint
  # failLevel: warning

  # # Only report diagnostics of this severity or higher
  # # Valid values: error, warning, info, hint (default)
  # logLevel: warning

  # Additional glob patterns to include (additive to defaults)
  include:
    - '**/*.xml.erb'

  # Glob patterns to exclude from linting
  exclude:
    - 'vendor/**/*'
    - 'node_modules/**/*'

  rules:
    # Disable a rule
    erb-no-extra-newline:
      enabled: false

    # Change rule severity
    html-tag-name-lowercase:
      severity: warning  # error, warning, info, or hint
```

### Rule-Level File Patterns

Apply rules to specific files using `include`, `only`, and `exclude` patterns:

```yaml [.herb.yml]
linter:
  rules:
    # Apply rule only to component files
    html-img-require-alt:
      include:
        - 'app/components/**/*'
      exclude:
        - 'app/components/legacy/**/*'

    # Restrict rule to specific directory (overrides include)
    html-tag-name-lowercase:
      only:
        - 'app/views/**/*'
      exclude:
        - 'app/views/admin/**/*'
```

**Pattern precedence:**
1. `only` - When present, rule applies ONLY to these files (ignores all `include`)
2. `include` - When `only` is absent, rule applies only to these files (additive)
3. `exclude` - Always applied regardless of `include` or `only`

### Force Flag

Process files even when excluded or when linter is disabled:

```bash
# Force linting when disabled in config
herb-lint --force

# Force linting on an excluded file
herb-lint --force app/views/excluded-file.html.erb
```

When using `--force` on an excluded file, the linter will show a warning but proceed with linting.

### Custom Rules

Create custom linter rules for project-specific requirements by placing ES module files (`.mjs`) in `.herb/rules/`:

::: info File Extension
Custom rules must use the `.mjs` extension to avoid Node.js module type warnings. The `.mjs` extension explicitly marks files as ES modules.
:::

::: code-group


```js [.herb/rules/no-div-tags.mjs]
import { BaseRuleVisitor, ParserRule } from "@herb-tools/linter"

class NoDivTagsVisitor extends BaseRuleVisitor {
  visitHTMLOpenTagNode(node) {
    if (node.tag_name?.value === "div") {
      this.addOffense(
        `Avoid using \`<div>\` tags. Consider using semantic HTML elements like \`<section>\`, \`<article>\`, \`<nav>\`, \`<main>\`, \`<header>\`, \`<footer>\`, or \`<aside>\` instead.`,
        node.tag_name.location
      )
    }

    super.visitHTMLOpenTagNode(node)
  }
}

export default class NoDivTagsRule extends ParserRule {
  static ruleName = "no-div-tags"

  check(result, context) {
    const visitor = new NoDivTagsVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
```

```js [.herb/rules/no-inline-styles.mjs]
import { BaseRuleVisitor, ParserRule, getAttributes, getAttributeName } from "@herb-tools/linter"

class NoInlineStylesVisitor extends BaseRuleVisitor {
  visitHTMLOpenTagNode(node) {
    const attributes = getAttributes(node)

    for (const attribute of attributes) {
      const attributeName = getAttributeName(attribute)

      if (attributeName === "style") {
        this.addOffense(
          `Avoid using inline \`style\` attributes. Use CSS classes instead.`,
          attribute.location
        )
      }
    }

    super.visitHTMLOpenTagNode(node)
  }
}

export default class NoInlineStylesRule extends ParserRule {
  static ruleName = "no-inline-styles"

  get defaultConfig() {
    return {
      enabled: true,
      severity: "warning"
    }
  }

  check(result, context) {
    const visitor = new NoInlineStylesVisitor(this.ruleName, context)
    visitor.visit(result.value)
    return visitor.offenses
  }
}
```

:::

**Calling `super` in visitor methods:**

Each `visitFooNode()` method in the base visitor does up to three things:

1. Calls `this.visitNode(node)`, a generic hook that runs for every node type
2. Calls `this.visitERBNode(node)`, a shared hook that only runs for ERB node types
3. Calls `this.visitChildNodes(node)`, which traverses the node's children

For example, `visitHTMLOpenTagNode()` calls `visitNode()` and `visitChildNodes()`, while `visitERBContentNode()` calls `visitNode()`, `visitERBNode()`, and `visitChildNodes()`.

Overriding a `visitFooNode()` method without calling `super` skips all three steps. Most importantly, `visitChildNodes()` is never called, so traversal stops at that node and the rule won't see anything below it. For leaf nodes like `ERBContentNode` this makes no difference, but for nodes with children like `HTMLElementNode`, `HTMLOpenTagNode`, or `ERBBlockNode` it means nested offenses go unreported.

As a general rule, always call `super.visitFooNode(node)` unless you deliberately want to control traversal yourself. If you do, there are two alternatives:

- `this.visitChildNodes(node)` traverses all children, but skips the `visitNode()` and `visitERBNode()` hooks
- `this.visit(node.someChild)` visits only the children you pick

**Rule Configuration:**

The `defaultConfig` getter is optional. If not specified, custom rules default to:
- `enabled: true` - Rule is enabled by default
- `severity: "error"` - Offenses are reported as errors
- `exclude: []` - No files are excluded

You can override the `defaultConfig` getter to customize these defaults, as shown in the example above where severity is set to `"warning"`.

**Rule Properties:**

- `static type` - Optional, defaults to `"parser"`. Can be `"parser"`, `"lexer"`, or `"source"`
- `static ruleName` - Required, the rule identifier used in configuration and output
- `check()` - Required, the method that checks for offenses
- `defaultConfig` - Optional, returns the default configuration for the rule
- `isEnabled()` - Optional, dynamically determines if the rule should run
- `autofix()` - Optional, implements automatic fixing for the rule
- `static needsPartialIndex` - Optional, set to `true` when the rule reads `context.partials`
- `static needsPartialCallerIndex` - Optional, set to `true` when the rule reads `context.partialCallers`

The CLI only builds the partial index and render graph when an enabled rule declares that it needs them, or when an enabled custom rule declares neither flag. A rule that reads either one without declaring it raises an error as soon as it uses the index.

Set `static formerNames = ["old-rule-name"]` when you rename a custom rule. The former name keeps working in `.herb.yml`, in `herb:disable` comments and with the `--only`, `--enable` and `--disable` flags, and the linter reports the new name.

Custom rules are loaded automatically by default. Use `--no-custom-rules` to disable them.

They are loaded from `.herb/rules/` in the project root. When you pass `--config-file`, the `.herb/rules/` folder next to that config file is loaded as well, so a config that lives in a subdirectory, such as a stricter setup for part of an app, can add its own custom rules on top of the project's. If both folders define a rule with the same name, the one next to the config file is used.

When custom rules are loaded, the linter will display them:

```
Loaded 2 custom rules:
  • no-inline-styles (.herb/rules/no-inline-styles.mjs)
  • require-aria-labels (.herb/rules/require-aria-labels.mjs)
```

::: warning Rule Name Clashes
If a custom rule has the same name as a built-in rule or another custom rule, you'll see a warning. The custom rule will override the built-in rule.
:::

::: tip Hot Reload
Custom rules are automatically reloaded when changed in editors with the Herb Language Server. No need to restart your editor!
:::

### Language Server Integration

The linter is automatically integrated into the [Herb Language Server](https://herb-tools.dev/projects/language-server), providing real-time validation in supported editors like VS Code, Zed, and Neovim.
