# Herb TypeScript Content Mapper

**Package:** [`@herb-tools/ts-content-mapper`](https://www.npmjs.com/package/@herb-tools/ts-content-mapper)

---

Type-checks the HTML in your HTML+ERB templates with `tsc`.

[Content mappers](https://www.typescriptlang.org/docs/handbook/content-mappers/introduction.html) are a TypeScript 7.1 feature that lets TypeScript read files in other languages. This one gives every HTML attribute in a template a type, so a misspelled attribute or a value the browser would ignore is reported where it was written.

```erb
<button type="sumbit">Save</button>
<input plceholder="Email">
```

```
app/views/users/new.html.erb(1,9): error TS2820: Type '"sumbit"' is not assignable to type '"button" | "reset" | "submit" | undefined'. Did you mean '"submit"'?
app/views/users/new.html.erb(2,8): error TS2561: Object literal may only specify known properties, but 'plceholder' does not exist in type 'InputAttributes'. Did you mean to write 'placeholder'?
```

## Installation

The content mapper needs TypeScript 7.1 or later.

:::code-group
```shell [npm]
npm add --save-dev @herb-tools/ts-content-mapper
```

```shell [pnpm]
pnpm add --save-dev @herb-tools/ts-content-mapper
```

```shell [yarn]
yarn add --dev @herb-tools/ts-content-mapper
```

```shell [bun]
bun add --dev @herb-tools/ts-content-mapper
```
:::

## Usage

Run `herb-lint --init` or `herb-format --init` in a project that has a `tsconfig.json` and TypeScript 7.1 or later. This creates a `tsconfig.herb.json` for your templates.

```json [tsconfig.herb.json]
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "composite": true,
    "declaration": true,
    "incremental": true,
    "noEmit": false,
    "emitDeclarationOnly": true,
    "rootDir": ".",
    "outDir": "node_modules/.cache/herb",
    "tsBuildInfoFile": "node_modules/.cache/herb/tsconfig.tsbuildinfo"
  },
  "contentMappers": [
    { "package": "@herb-tools/ts-content-mapper" }
  ],
  "files": [],
  "include": ["**/*.html.erb", "**/*.html.herb"]
}
```

It also references the new file in your `tsconfig.json`, so that editors find it. If your `tsconfig.json` already has `references`, add this entry to them yourself.

```json [tsconfig.json]
{
  "references": [
    { "path": "./tsconfig.herb.json" }
  ]
}
```

TypeScript only allows references to configs that can write files, which is why `tsconfig.herb.json` sets these compiler options.

It handles `.html.erb` and `.html.herb` files. Set `extensions` on the entry to choose others.

Content mappers run code from `node_modules`, so TypeScript asks you to allow that explicitly.

```shell
tsc -p tsconfig.herb.json --noEmit --runExternalCode
```

Running `tsc` on its own still only checks your TypeScript and JavaScript. `tsc --build` also builds referenced configs, so it needs `--runExternalCode` too.

You can also add `contentMappers` to your `tsconfig.json` and check everything in one run. Every `tsc` command that uses the file then needs `--runExternalCode`, and fails without it.

### Projects without TypeScript

Your project doesn't need any TypeScript or JavaScript of its own. TypeScript only runs the check, so Node.js and a `package.json` are enough. Install TypeScript next to the content mapper.

```shell
npm add --save-dev typescript@^7.1 @herb-tools/ts-content-mapper
```

Then add a `tsconfig.json` that only includes your templates.

```json
{
  "compilerOptions": {
    "noEmit": true
  },
  "contentMappers": [
    { "package": "@herb-tools/ts-content-mapper" }
  ],
  "include": ["app/views"]
}
```

Run the check with `npx`, locally or in CI.

```shell
npx tsc --runExternalCode
```

If you include a directory with plain JavaScript files, TypeScript doesn't report type errors in them unless you enable `checkJs`.

## Editors

Editors that use the TypeScript 7.1 language server show the same errors while you edit a template. Hovering an attribute shows the values it allows, and they are suggested as completions.

### Visual Studio Code

Install the [TypeScript 7 extension](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview) and set up the `tsconfig.json` as described above. TypeScript only runs content mappers in a trusted workspace. The `js/ts.contentMappers.enabled` setting turns them on or off.

The extension only starts once you open a JavaScript or TypeScript file. Your templates aren't checked until then.

TypeScript also registers itself as a formatter for your templates. If you format them with the [Herb extension](https://marketplace.visualstudio.com/items?itemName=marcoroth.herb-lsp), set it as the default formatter, otherwise Format Document has no effect until you choose one.

```json [settings.json]
{
  "[erb]": {
    "editor.defaultFormatter": "marcoroth.herb-lsp"
  }
}
```

### Other editors

Start the language server that comes with TypeScript.

```shell
npx tsc --lsp --stdio
```

Content mappers are off by default. Set `runExternalCode` in the initialization options to allow them.

```json
{
  "runExternalCode": true
}
```

## What is checked

Attribute names are checked against the attributes the element supports, and values are checked where HTML only allows certain keywords or a number. Attributes and tags inside ERB control flow are checked like any other, in every branch.

A value that contains ERB is accepted as it is, because its content is only known when the template renders. Obsolete attributes like `bgcolor` are accepted too, since email templates still depend on them.

Attributes with a prefix, like `data-controller`, `x-data`, `hx-get` or `@click`, belong to a framework and are not checked. The exception is `aria-*`, which HTML defines. Event handler attributes, SVG, MathML and custom elements are not checked either.

The attributes of the Action View helpers `tag` and `content_tag` are checked like those of an HTML tag. Helpers like `link_to` are not checked, because some of their options are not attributes.

```erb
<%= tag.button "Save", type: "sumbit" %>
```
