---
title: Using Herb with Neovim
head:
  - - meta
    - property: og:image
      content: /herb-neovim.png
---

# {{ $frontmatter.title }}

Multiple ways to integrate the Herb Language Server with Neovim for HTML+ERB development.

![Herb with Neovim](/herb-neovim.png)

## Installation Options

### [`nvim-lspconfig`](https://github.com/neovim/nvim-lspconfig)

First, install the Herb Language Server globally:

:::code-group

```bash [npm]
npm install -g @herb-tools/language-server
```

```bash [yarn 1]
yarn global add @herb-tools/language-server
```

```bash [yarn 4]
yarn dlx -q @herb-tools/language-server --stdio
```

```bash [pnpm]
pnpm add -g @herb-tools/language-server
```

```bash [bun]
bun add -g @herb-tools/language-server
```
:::

Then you can set up Herb using `nvim-lspconfig` with a simple configuration:


::: code-group

```lua [nvim <= 0.10]
require('lspconfig').herb_ls.setup()
```

```lua [nvim 0.11+]
require('lspconfig')
vim.lsp.enable('herb_ls')
```

:::

### [`mason.nvim`](https://github.com/mason-org/mason.nvim)

Install the Herb Language Server using Mason:

1. Open Mason: `:Mason`
2. Search for `herb-language-server`
3. Install with `i`

Then configure in your `init.lua`:

```lua
require('lspconfig').herb_ls.setup()
```

### Manual Configuration

First, install the language server globally:

:::code-group

```bash [npm]
npm install -g @herb-tools/language-server
```

```bash [yarn 1]
yarn global add @herb-tools/language-server
```

```bash [yarn 4]
yarn dlx -q @herb-tools/language-server --stdio
```

```bash [pnpm]
pnpm add -g @herb-tools/language-server
```

```bash [bun]
bun add -g @herb-tools/language-server
```
:::

Then add this to your Neovim configuration:

:::code-group

```lua [Lua]
vim.api.nvim_create_autocmd("FileType", {
  pattern = { "eruby", "erb" },
  callback = function()
    vim.lsp.start({
      name = "herb-language-server",
      cmd = { "herb-language-server", "--stdio" },
      root_dir = vim.fs.dirname(vim.fs.find({ ".git", "Gemfile" }, { upward = true })[1]),
      capabilities = require('cmp_nvim_lsp').default_capabilities(),
    })
  end,
})
```

```vim [Vimscript]
augroup HerbLSP
  autocmd!
  autocmd FileType eruby,erb call s:StartHerbLSP()
augroup END

function! s:StartHerbLSP()
  if executable('herb-language-server')
    call v:lua.vim.lsp.start({
      \ 'name': 'herb-language-server',
      \ 'cmd': ['herb-language-server', '--stdio'],
      \ 'root_dir': v:lua.vim.fs.dirname(v:lua.vim.fs.find(['.git', 'Gemfile'], {'upward': v:true})[0])
      \ })
  endif
endfunction
```
:::

## Linting with [`nvim-lint`](https://github.com/mfussenegger/nvim-lint)

If you use `nvim-lint` for your linters, it ships a built-in `herb` linter that runs `herb-lint` and shows its offenses as Neovim diagnostics. You don't need it if you already use the Herb Language Server, since the language server reports the same linter offenses.

First, install the Herb Linter globally so the `herb-lint` executable is on your `PATH`:

:::code-group

```bash [npm]
npm install -g @herb-tools/linter
```

```bash [yarn 1]
yarn global add @herb-tools/linter
```

```bash [pnpm]
pnpm add -g @herb-tools/linter
```

```bash [bun]
bun add -g @herb-tools/linter
```
:::

Then register the `herb` linter for the `eruby` filetype and trigger it from an autocommand:

```lua
require('lint').linters_by_ft = {
  eruby = { 'herb' },
}

vim.api.nvim_create_autocmd({ "BufWritePost" }, {
  callback = function()
    require('lint').try_lint()
  end,
})
```

The `herb` linter reads the file from disk, so it lints the saved state of the buffer. Running it on `BufWritePost` keeps the diagnostics in sync with what `herb-lint` sees.

## Troubleshooting

Check if the server is running:
```vim
:LspInfo
```

View server logs:
```vim
:LspLog
```

## Other editors

If you are looking to use Herb in another editor, check out the instructions on the [editor integrations page](/integrations/editors).
