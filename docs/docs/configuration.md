# Configuration <Badge type="tip" text="^0.8.0" />

Herb uses a `.herb.yml` configuration file to customize how the tools behave in your project. This configuration is shared across all Herb tools including the linter, formatter, and language server.

## Configuration File Location

The configuration file should be placed in your project root as `.herb.yml`:

```
your-project/
├── .herb.yml    # Herb configuration
├── Gemfile
├── app/
└── ...
```

::: warning Only `.herb.yml` is read
`.herb.yml` is the only filename Herb reads, following the convention used by Rails and most other Ruby tooling. A file named `.herb.yaml`, `herb.yml`, or `herb.yaml` is ignored, and every Herb tool warns about it so it doesn't look like your configuration is being applied:

```
⚠ Ignoring /your-project/.herb.yaml: Herb only reads `.herb.yml`. Rename it to `.herb.yml` to apply it.
```
:::

## Configuration Priority

Configuration settings are applied in the following order (highest to lowest priority):

1. **Project configuration** (`.herb.yml` file)
2. **Editor settings** (VS Code workspace/user settings)
3. **Default settings**

## Basic Configuration

### Default Behavior (No Config File)

If no `.herb.yml` file exists in your project:

- **Language Server**: Uses built-in defaults and works out-of-the-box
- **Linter**: Enabled with all rules (automatic exclusion of `parser-no-errors` in language server only)
- **Formatter**: Disabled by default (experimental feature)
- **Editor settings**: VS Code user/workspace settings are respected

::: tip Recommended for Projects
If you're using Herb in a project with multiple developers, it's highly recommended to create a `.herb.yml` configuration file and commit it to your repository. This ensures all team members use consistent linting rules and formatting settings, preventing configuration drift and maintaining code quality standards across the project.
:::

### Creating a Configuration File

To create a `.herb.yml` configuration file in your project, run either CLI tool with the `--init` flag.

Create config using the linter:
```bash
herb-lint --init
```

Or create config using the formatter:
```bash
herb-format --init
```

This will generate a configuration file with sensible defaults:

<<< @/../../javascript/packages/config/src/config-template.yml{yaml}

If the project has a `tsconfig.json` and TypeScript 7.1 or later is installed, `--init` also creates a `tsconfig.herb.json` that type-checks the HTML attributes in your templates, and references it in the `tsconfig.json`. See the [TypeScript Content Mapper](/projects/ts-content-mapper) for how to run it.

### Keeping the Configuration in Sync <Badge type="tip" text="^0.12.1" />

Some settings describe your project and go out of date when the project or Herb changes. Run `upgrade` to update them:

```bash
bundle exec herb upgrade
```

The command first syncs the settings, and then upgrades the linter when the `version` in your `.herb.yml` is missing or older than the installed Herb. The linter checks the new rules against your templates, disables the ones that report offenses, and updates the `version`. That step needs Node.js. A new file, or one without any settings, gets the installed version during the sync, so the linter step is skipped. When you set `linter.enabled` to `false`, there are no rules to check, so the command updates the `version` itself.

To only sync the settings, run `config sync`:

```bash
bundle exec herb config sync
```

It creates `.herb.yml` if there is none, and otherwise keeps your comments and every other setting as they are. It writes two settings:

- `parser.ruby_version` is set to the version of the Ruby that runs the command, so run it with the Ruby your app uses. An outdated value is updated.
- `framework` is added for Rails and Hanami applications. A value you already set is never changed.

It does not update the `version` in a file that already has settings, because the version decides which linter rules are on.

Both commands edit the settings with the [`yerba`](https://github.com/marcoroth/yerba) gem. ReActionView already depends on it. In any other application, add it to the development group of your Gemfile:

```ruby [Gemfile]
gem "yerba", group: :development
```

To see what is outdated without changing the file, run `config check`. It exits with status `1` when a setting is out of date:

```bash
bundle exec herb config check
```

`herb dev` runs the same check when it starts and tells you to run `herb upgrade`. It never changes the file itself. When `.herb.yml` changes while it is running, `herb dev` reloads the configuration on its own.

A tool that runs inside your application can use the same check from Ruby. With `overwrite: false` it only adds missing settings and keeps every value that is already there:

```ruby
require "herb/configuration/sync"

Herb::Configuration::Sync.new(Rails.root.to_s).apply(overwrite: false)
```

## Framework Configuration <Badge type="info" text="^0.10.0" />

The `framework` option tells Herb which framework renders your templates:

```yaml [.herb.yml]
framework: actionview
```

Every tool tailors itself to that answer. It decides what Herb may assume about a template, which rules apply, and which optimizations it can take. Each value describes something different:

| Value | Templates |
|---|---|
| `ruby` (default) | plain ERB, with no framework helpers in scope |
| `actionview` | Action View templates, with their helpers, partials, and strict locals |
| `hanami` | Hanami views, with their parts and helpers |
| `sinatra` | Sinatra templates, with their helpers |

Rules that only make sense for one framework declare which frameworks they apply to and stay quiet everywhere else. A rule that says nothing about frameworks applies to all of them. See the [`frameworks`](#rule-configuration-options) rule option for widening or narrowing that per rule, or set `enabled: true` on a rule to [run it on any framework](#enabling-framework-specific-rules).

When the option isn't set, Herb falls back to `ruby` and treats every template as plain ERB, which is the most conservative behavior it has. The [`herb-config-framework-option`](/linter/rules/herb-config-framework-option.md) rule reports that, and suggests a value when a template shows what renders it:

```
No `framework` is set in `.herb.yml`, so Herb assumes plain `ruby` templates. `image_tag` is an Action View helper, so this project looks like `actionview`. Set `framework: actionview` to get the rules, assumptions, and optimizations that come with it.
```

Setting the option to any value silences the rule, including `ruby` when that is what your project means. In an editor, the diagnostic carries a quick fix that writes the value into your `.herb.yml` for you.

## Command Line Overrides

The CLIs support a `--force` flag to override project configuration.


Force linting even if disabled in `.herb.yml`:
```bash
herb-lint --force app/views/
```

Force linting on a file excluded by configuration:
```bash
herb-lint --force app/views/excluded-file.html.erb
```

Force formatting even if disabled in `.herb.yml`:
```bash
herb-format --force --check app/views/
```

When using `--force` on an explicitly specified file that is excluded by configuration patterns, the CLI will show a warning but proceed with processing the file.

The linter CLI also supports an `--only` flag <Badge type="info" text="^0.10.3" /> to run a specific set of rules, whatever their `enabled` state in `.herb.yml`.

Only run the given rules, regardless of how they are configured:
```bash
herb-lint --only html-img-require-alt,html-tag-name-lowercase app/views/
```

Rules passed to `--only` run even when they are disabled, not enabled by default, or gated by the `version` in your `.herb.yml`. Which files get linted, the rule-level `include`, `only` and `exclude` patterns, and the configured severities are unaffected.

The `--all-rules` flag <Badge type="info" text="^0.10.3" /> is the counterpart to `--only` and widens the run to every available rule, ignoring the same parts of the rule configuration in `.herb.yml` and keeping the rest.

Run every rule, regardless of how it is configured:
```bash
herb-lint --all-rules app/views/
```

Since the two flags pull in opposite directions, `--all-rules` and `--only` can't be combined.

Both flags also lower the [`logLevel`](#linter-options) for that run, down to the lowest severity that came up, so the rules you asked to run always get reported instead of being filtered out of the output. Passing `--log-level` explicitly keeps the level you gave it. The summary says so whenever it happens:

```
  Log level    hint | lowered from warning by --only
```

Use `--no-cross-file` to lint each selected template independently. Herb skips building the project's partial index and render graph, so it won't report offenses that depend on other templates, such as a `render` call missing a required local declared in a partial.

```bash
herb-lint --no-cross-file app/views/posts/
```

In this mode, Herb honors `herb:disable` comments for rules that read other templates but skips checking whether those comments are still needed or their counts are current. Each of their counts suppresses up to that many offenses. The `--update-disable-counts`, `--upgrade` and `--disable-failing` options are incompatible with `--no-cross-file`.

Without the flag, Herb still skips building the partial index and render graph when no enabled rule needs them.

## Linter Configuration

Configure the linter behavior and rules:

```yaml [.herb.yml]
linter:
  enabled: true  # Enable/disable linter globally

  # # Exit with error code when diagnostics of this severity or higher are present
  # # Valid values: error (default), warning, info, hint
  # failLevel: error

  # # Only report diagnostics of this severity or higher
  # # Valid values: error, warning, info, hint (default)
  # logLevel: warning

  # Additional glob patterns to include (additive to defaults)
  include:
    - '**/*.xml.erb'
    - 'custom/**/*.html'

  # Glob patterns to exclude from linting
  exclude:
    - 'vendor/**/*'
    - 'node_modules/**/*'
    - 'app/views/admin/**/*'

  rules:
    # Disable a specific rule
    erb-no-extra-newline:
      enabled: false

    # Override rule severity
    html-tag-name-lowercase:
      severity: warning  # Options: error, warning, info, hint

    # Rule with file pattern restrictions
    html-img-require-alt:
      # Only apply this rule to files matching these patterns
      only:
        - 'app/views/**/*'
      # Don't apply this rule to these files (even if they match 'only')
      exclude:
        - 'app/views/admin/**/*'

    # Rule with additive include patterns
    erb-no-extra-newline:
      # Apply this rule to additional file patterns (ignored if 'only' is present)
      include:
        - 'app/components/**/*'
      # Exclude specific files from this rule
      exclude:
        - 'app/components/legacy/**/*'
```

### Default File Patterns

By default, Herb processes these file patterns:
- `**/*.herb`
- `**/*.html`
- `**/*.html.erb`
- `**/*.html.herb`
- `**/*.html+*.erb`
- `**/*.rhtml`
- `**/*.turbo_stream.erb`

And excludes these patterns by default:
- `coverage/**/*`
- `log/**/*`
- `node_modules/**/*`
- `storage/**/*`
- `tmp/**/*`
- `vendor/**/*`

Both `include` and `exclude` patterns are **additive**, they add to the defaults rather than replacing them.

### Linter Options

- **`enabled`**: `true` or `false` - Enable or disable the linter globally
- **`failLevel`** <Badge type="info" text="v0.8.7+" />: `error`, `warning`, `info`, or `hint` - Exit with error code when diagnostics of this severity or higher are present (default: `error`). Useful for CI/CD pipelines where you want stricter enforcement. Can also be set via `--fail-level` CLI flag.
- **`logLevel`** <Badge type="info" text="^0.11.0" />: `error`, `warning`, `info`, or `hint` - Only report diagnostics of this severity or higher (default: `hint`, meaning everything is reported). This affects the CLI output only: lower-severity offenses are still counted in the summary, still respected by `failLevel`, and still shown in your editor, they just aren't printed individually or annotated in CI. Useful for keeping CI output focused on what matters. To hide a rule in the editor as well, use the rule's `severity` option with separate `editor` and `cli` values. Can also be set via `--log-level` CLI flag. Runs that pick their own rules with `--only` or `--all-rules` lower this level automatically, unless `--log-level` is passed explicitly.
- **`include`**: Array of glob patterns - Additional file patterns to lint (additive to defaults)
- **`exclude`**: Array of glob patterns - Additional patterns to exclude from linting (additive to defaults)

### Rule Configuration Options

Each rule can be configured with the following options:

- **`enabled`**: `true` or `false` - Enable or disable the rule
- **`severity`**: `error`, `warning`, `info`, or `hint` - Set the severity level
- **`include`**: Array of glob patterns - Restrict rule to files matching these patterns (can override parent excludes)
- **`only`**: Array of glob patterns - Restrict rule to ONLY these files (can override parent excludes, overrides `include`)
- **`exclude`**: Array of glob patterns - Exclude files from this rule (always applied)
- `frameworks`: Array of `ruby`, `actionview`, `hanami`, or `sinatra` - Only run the rule when the project's `framework` is one of these (overrides the rule's own default)

### Enabling Rules from the Command Line <Badge type="tip" text="^0.12.0" />

Use `--enable` to turn on rules without editing `.herb.yml` by hand. It accepts a comma-separated list and can be passed multiple times:

```bash
herb-lint --enable html-no-title-attribute,html-no-style-elements
```

Each rule gets `enabled: true`, and the rest of the file, including your comments, is kept. If the project doesn't have a `.herb.yml` yet, Herb creates one.

### Disabling Rules from the Command Line <Badge type="tip" text="^0.12.1" />

Use `--disable` to set `enabled: false` for a comma-separated list of rules:

```bash
herb-lint --disable html-no-title-attribute,html-no-style-elements
```

Herb creates `.herb.yml` if needed. Use `--config-file` to choose a different config file, for example `config/custom.herb.yml`.

### Enabling Framework-Specific Rules

Setting `enabled: true` on a rule runs it whatever `framework` is set to. Combined with `only`, this lets a project that renders most of its templates without Action View apply Action View rules to the directories that do use it:

```yaml [.herb.yml]
framework: ruby

linter:
  rules:
    actionview-no-silent-render:
      enabled: true
      only:
        - "lib/generators/**/*"
```

If the rule also sets `frameworks`, that list decides where it runs. Turning on every rule with `all: enabled: true` doesn't have this effect, so each framework-specific rule has to be enabled by name.

Enabling a rule this way doesn't change how templates are parsed. Herb only reads Action View helpers like `tag.div` as HTML elements under `framework: actionview`, so rules that depend on that can report less on other frameworks.

### Setting the Default for All Rules <Badge type="tip" text="^0.11.0" />

The `all` pseudo rule sets the default `enabled` state for every rule you don't list explicitly. It's the way to opt into a fully explicit rule set without having to know (and repeat) which rules are on by default:

```yaml [.herb.yml]
linter:
  enabled: true

  rules:
    # Turn every rule off ...
    all:
      enabled: false

    # ... and opt back in to exactly the ones you want
    html-no-event-handlers:
      enabled: true

    html-img-require-alt:
      enabled: true
```

Setting `all: enabled: true` does the opposite and turns on every rule, including the ones that are off by default:

```yaml [.herb.yml]
linter:
  rules:
    all:
      enabled: true

    # Individual rules can still be turned back off
    html-no-title-attribute:
      enabled: false
```

`all` also accepts `severity`, which sets the default severity for every rule that doesn't specify its own:

```yaml [.herb.yml]
linter:
  rules:
    all:
      severity: warning

    # Individual rules can still set their own
    html-img-require-alt:
      severity: error
```

This is the shortest way to make a whole project report at one level. It supports the split form too, so `severity: { editor: hint, cli: error }` keeps the editor quiet while CI still fails.

A few details worth knowing:

- **Explicit configuration always wins.** A rule that appears in `rules` follows its own `enabled` setting, no matter what `all` says.
- **Listing a rule without `enabled` enables it.** `html-img-require-alt: { severity: warning }` under `all: enabled: false` turns the rule on, the same way it would without `all`.
- **`all: enabled: true` bypasses version gating.** Normally the `version` in your `.herb.yml` holds back rules introduced in later releases. Enabling everything means exactly that, so nothing gets held back. Under `all: enabled: false` version gating makes no difference either way, since those rules are off regardless.
- **`--only` and `--all-rules` still take precedence**, since both flags ignore whether a rule is enabled.
- **`severity` on `all` sets the default severity.** Every rule that doesn't set its own `severity` reports at the one `all` gives, overriding the rule's built-in default.
- Only `enabled` and `severity` are meaningful on `all`. Other rule options like `include`, `only`, `exclude`, and `frameworks` aren't inherited by the individual rules. Use `linter.include` and `linter.exclude` to scope the whole linter.

::: warning
`all` is a reserved name inside `rules`, it's never treated as an actual rule.
:::

#### Pattern Precedence

When configuring rule-level file patterns:

1. If **`only`** or **`include`** matches the path: **bypasses parent-level excludes** (`linter.exclude`, `files.exclude`, defaults)
2. If no `only`/`include` patterns or path doesn't match: respects all parent-level excludes
3. **`exclude`** is always applied regardless of `include` or `only`

::: tip Overriding Parent Excludes
Use `rule.include` or `rule.only` to run a specific rule on files that are normally excluded. For example, to lint files in `vendor/` with a specific rule even though `vendor/**/*` is excluded by default:

```yaml
linter:
  rules:
    html-tag-name-lowercase:
      include:
        - 'vendor/**/*'
```
:::

Example:

```yaml [.herb.yml]
linter:
  rules:
    # This rule only runs on component files, excluding legacy ones
    some-rule:
      include:
        - 'app/components/**/*'
      exclude:
        - 'app/components/legacy/**/*'

    # This rule only runs on views, with 'only' overriding any includes
    another-rule:
      include:
        - 'app/components/**/*'  # This is ignored because 'only' is present
      only:
        - 'app/views/**/*'
      exclude:
        - 'app/views/admin/**/*'
```

## Parser Configuration <Badge type="tip" text="^0.11.0" />

Every Herb tool parses your templates, so anything that changes how a template is read belongs here:

```yaml [.herb.yml]
parser:
  erb_openers:
    - graphql
```

### `erb_openers`

Extra ERB tag openers to recognize, written without the leading `<%`. A tag opened this way holds something other than Ruby, so its body is left out of the compiled template and is never reported as a Ruby error.

The `graphql-client` gem is the common case. Without this setting a query written as `<%graphql … %>` is read as Ruby, and the linter, formatter, and Language Server all report it as broken. With it, the same file is clean:

```yaml [.herb.yml]
parser:
  erb_openers:
    - graphql
```

An opener ending in a letter, digit, or underscore matches only on a word boundary, so `graphql` picks up `<%graphql query %>` and leaves `<%graphql_helper %>` as ordinary Ruby. See [Parser Options](/parser-options#erb-openers) for the full behavior.

### `ruby_version` <Badge type="tip" text="^0.11.2" />

The Ruby version whose syntax the Ruby inside ERB tags is parsed with. By default Herb uses the syntax of the latest released Ruby, which can differ from the Ruby your app runs on. Set it to the version your app runs on to get the same syntax errors Ruby would report:

```yaml [.herb.yml]
parser:
  ruby_version: "3.4"
```

The version works with and without quotes. Herb versions before 0.12.1 need the quotes. The accepted values are `"3.3"`, `"3.4"`, `"4.0"` and `"4.1"`. See [Parser Options](/parser-options#ruby-version) for the full behavior.

Unlike the `engine` section below, `parser` is read by every tool, since all of them have to agree on how a template is read.

## Engine Configuration <Badge type="tip" text="v0.9.0+" />

Configure the template engine behavior:

```yaml [.herb.yml]
engine:
  validators:
    security: true       # Enable/disable security validation (default: true)
    nesting: true        # Enable/disable HTML nesting validation (default: true)
    accessibility: true  # Enable/disable accessibility validation (default: true)
    generator_template: true # Enable/disable the generator template check (default: true)
```

The `engine` section is only read by `Herb::Engine` when it compiles templates. The tools that don't compile templates (`herb-lint`, `herb-format`, and the Language Server) pass it through without validating it, so an engine option they don't know about won't make them reject your configuration file.

### Validators

The engine runs validators on templates during compilation. Each validator can be individually enabled or disabled:

- **`security`**: Detects ERB output tags (`<%= %>`) in unsafe positions like attribute names or attribute positions. Prevents potential XSS vulnerabilities. _(default: `true`)_
- **`nesting`**: Validates HTML nesting rules, such as block elements inside `<p>`, nested anchors, or interactive elements inside `<button>`. _(default: `true`)_
- **`accessibility`**: Validates accessibility-related attributes. _(default: `true`)_
- **`generator_template`**: Reports a template that writes literal ERB through `<%% %>`, which makes it a generator template instead of a page to render. Turning it off compiles such a file to its literal ERB output. _(default: `true`)_

A validator that is disabled (`false`) is not built into the stack that `Herb::Engine::Validators.all` returns, so it never runs.

### Whether a finding refuses to compile

Each validator decides that for itself, through `fatal:`, which is set programmatically rather than in `.herb.yml`. A fatal validator aborts compilation when it reports an error. One that is not fatal reports the same thing and lets the template compile, so the page still renders and the finding reaches the browser instead.

**Refuses to compile (default)**
```ruby
Herb::Engine.new(source, visitors: Herb::Engine::Validators.all)
```

**Reports and lets the template compile**
```ruby
Herb::Engine.new(source, visitors: Herb::Engine::Validators.all(fatal: false))
```

**Runs no validators at all**
```ruby
Herb::Engine.new(source)
```

The engine validates nothing on its own, so leaving the validators out is all it takes to skip them.

### Overriding Validators Programmatically

Validator settings from `.herb.yml` can be overridden when asking for the set:

**Disable security validator for this template only**
```ruby
Herb::Engine.new(source, visitors: Herb::Engine::Validators.all(security: false))
```

**Pick the validators directly, ignoring `.herb.yml`**
```ruby
Herb::Engine.new(source, visitors: [Herb::Engine::Validators::NestingValidator.new])
```

See [`Herb::Engine` validators](/projects/engine#validators) for the full set and how to order them.

## Formatter Configuration

Configure the formatter behavior:

```yaml [.herb.yml]
formatter:
  enabled: false       # Disabled by default (experimental)
  indentWidth: 2       # Number of spaces for indentation
  indentStyle: space   # "space" or "tab"
  maxLineLength: 80    # Maximum line length before wrapping

  # Additional glob patterns to include (additive to defaults)
  include:
    - '**/*.xml.erb'

  # Glob patterns to exclude from formatting
  exclude:
    - 'app/views/generated/**/*'
    - 'vendor/**/*'
```

### Formatter Options

- **`enabled`**: `true` or `false` - Enable or disable the formatter
- **`indentWidth`**: Number (default: `2`) - Spaces per indent level
- **`indentStyle`**: `"space"` or `"tab"` (default: `"space"`) <Badge type="tip" text="^0.11.0" /> - Character used for indentation
- **`maxLineLength`**: Number (default: `80`) - Maximum line length
- **`include`**: Array of glob patterns - Additional patterns to format (additive to defaults)
- **`exclude`**: Array of glob patterns - Additional patterns to exclude from formatting (additive to defaults)

::: warning Experimental Feature
The formatter is currently experimental. Enable it in `.herb.yml` and test thoroughly before using in production.
:::

## Top-Level File Configuration

Global file configuration that applies to both linter and formatter:

```yaml [.herb.yml]
files:
  # Additional glob patterns to include (additive to defaults, applies to all tools)
  include:
    - '**/*.xml.erb'
    - '**/*.rss.erb'

  # Additional global exclude patterns (additive to defaults, applies to all tools)
  exclude:
    - 'public/**/*'
    - 'generated/**/*'
```

### Configuration Merging

Both `include` and `exclude` patterns are **additive** at all levels - your patterns are added to the defaults rather than replacing them.

File patterns are merged in the following order:

1. **Defaults**: Built-in include patterns (`**/*.html.erb`, etc.) and exclude patterns (`node_modules/**/*`, `vendor/**/*`, etc.)
2. **Top-level `files.include`/`files.exclude`**: Added to defaults
3. **Tool-level patterns** (e.g., `linter.include`, `linter.exclude`): Added to the combined list

Example:

```yaml [.herb.yml]
files:
  include:
    - '**/*.xml.erb'    # Applies to all tools
  exclude:
    - 'public/**/*'     # Added to default excludes for all tools

linter:
  include:
    - '**/*.custom.erb' # Only applies to linter
  exclude:
    - 'legacy/**/*'     # Added to excludes for linter only
```

Result for linter:
- Includes: All defaults + `**/*.xml.erb` + `**/*.custom.erb`
- Excludes: All defaults + `public/**/*` + `legacy/**/*`

### Include Precedence <Badge type="tip" text="^0.11.0" />

When a file matches both an `include` and an `exclude` pattern, the more specific pattern wins. Herb compares the leading path segments of each pattern that contain no glob characters, and the `include` pattern takes precedence when it points at the same directory as the `exclude` pattern or at one below it.

| `exclude` pattern | `include` pattern | Winner |
| --- | --- | --- |
| `vendor/**/*` | `vendor/keep/**/*.html.erb` | `include`, it names a directory below `vendor/` |
| `vendor/**/*` | `**/*.html.erb` | `exclude`, the include names no directory |
| `app/views/legacy/**/*` | `app/views/**/*.html.erb` | `exclude`, it is the more specific of the two |
| `**/*.generated.html.erb` | `app/views/**/*.html.erb` | `exclude`, it selects files by name and not by location |

The comparison is the same at every level, so this works with `files.include`, `linter.include`, and `formatter.include`. A file has to out-specify every `exclude` pattern it matches to be kept.

::: tip Including Previously Excluded Files
To lint files inside a default-excluded directory such as `vendor/**/*` or `coverage/**/*`, add a pattern naming the subdirectory you want back:

```yaml [.herb.yml]
files:
  include:
    - 'vendor/keep/**/*.html.erb'
```

Everything under `vendor/keep/` is now linted, and the rest of `vendor/` stays excluded. Widening the pattern to `**/*.html.erb` would not work, because a pattern that names no directory never overrides an `exclude`.
:::

## Anchors, Aliases, and Merge Keys <Badge type="tip" text="^0.11.0" />

`.herb.yml` supports YAML anchors (`&name`), aliases (`*name`), and merge keys (`<<:`), which are useful when the same block is repeated across rules or tools.

```yaml [.herb.yml]
linter:
  rules:
    html-tag-name-lowercase: &disabled
      enabled: false

    html-no-self-closing:
      <<: *disabled
```

An anchor has to be declared before it can be aliased. To declare one without attaching it to a real setting, use a top-level key prefixed with `x-`. These keys are ignored when the configuration is validated:

```yaml [.herb.yml]
x-strict: &strict
  enabled: true
  severity: error

linter:
  rules:
    html-no-event-handlers:
      <<: *strict

    html-no-duplicate-ids:
      <<: *strict
```

Keys declared locally still win over merged ones, so a merged block can be overridden per rule:

```yaml [.herb.yml]
x-strict: &strict
  enabled: true
  severity: error

linter:
  rules:
    html-no-event-handlers:
      <<: *strict
      severity: warning # overrides the merged `error`
```

::: warning Editing aliased values
Commands that write to `.herb.yml`, such as the VS Code settings commands, `herb-lint --enable`, and `herb-lint --disable`, change the value in place. If that value carries an anchor, every key aliasing it changes too. Herb reports the affected keys when this happens.
:::

Top-level keys that are not prefixed with `x-` are still validated, so a typo like `linterr:` is reported rather than silently ignored.

## Inspecting Configuration

Use the `bundle exec herb config` command to inspect the resolved configuration and see which files will be processed:

Show general configuration and files:

```bash
bundle exec herb config
```

Show configuration for a specific tool:
```bash
bundle exec herb config --tool linter
bundle exec herb config --tool formatter
```

If you don't specify a path it assume the current directory
```bash
bundle exec herb config .
```

You can also pass in a path to another directory:
```bash
bundle exec herb config ../other-project/
```

### General Configuration

Running `bundle exec herb config .` displays:

- **Project root**: The detected project root directory
- **Config file**: Path to the `.herb.yml` file (or "(using defaults)" if none)
- **Include patterns**: All patterns used to find files
- **Exclude patterns**: All patterns used to exclude files
- **Files**: List of included and excluded files with their status

Example output:

```
Herb Configuration

Project root: /path/to/project
Config file:  /path/to/project/.herb.yml

Include patterns:
  + **/*.herb
  + **/*.html.erb
  + **/*.html
  + **/*.turbo_stream.erb

Exclude patterns:
  - coverage/**/*
  - node_modules/**/*
  - vendor/**/*

Files (42 included, 5 excluded):

  Included:
    ✓ app/views/home/index.html.erb
    ✓ app/views/layouts/application.html.erb

  Excluded:
    ✗ vendor/bundle/gem/template.html.erb (vendor/**/*)]

Tip: Use --tool linter or --tool formatter to see tool-specific configuration
```

### Tool-Specific Configuration

Use the `--tool` flag to see configuration for a specific tool:

```bash
bundle exec herb config . --tool linter
```

This shows:
- Combined patterns from `files.*` and `linter.*` (or `formatter.*`)
- Files that would be processed by that specific tool
- A warning if the tool is disabled in configuration

Example output:

```
Herb Configuration for Linter

Project root: /path/to/project
Config file:  /path/to/project/.herb.yml

Include patterns (files + linter):
  + **/*.html.erb
  + **/*.custom.erb

Exclude patterns (files + linter):
  - node_modules/**/*
  - vendor/**/*
  - legacy/**/*

Files for linter (40 included, 7 excluded):

  Included:
    ✓ app/views/home/index.html.erb

  Excluded:
    ✗ legacy/old.html.erb (legacy/**/*)
```

::: tip Debugging Configuration
The `bundle exec herb config` command is useful for:
- Verifying your `.herb.yml` is being read correctly
- Understanding why certain files are included or excluded
- Debugging tool-specific patterns
- Confirming the project root detection
:::
