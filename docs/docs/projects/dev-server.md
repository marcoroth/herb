# Herb Dev Server

The Herb Dev Server watches template files and provides real-time hot-reloading during development via WebSocket.

> [!WARNING]
> The dev server is experimental and may not work correctly in all cases.

## Usage

```bash
herb dev [directory] [--port 8592]
```

The server starts watching all template files in the directory, diffs changes using the Herb diff engine, and broadcasts updates to connected clients.

## Allowed Origins <Badge type="tip" text="^0.11.4" />

The server accepts a WebSocket connection only from a page it trusts, so a page from another site open in the same browser cannot read your templates and their errors. By default it trusts:

- connections without an `Origin` header, such as a client outside the browser
- pages served from `localhost`, any `*.localhost` host, `127.0.0.1` or `[::1]`, on any port

When your application runs on another host, list its origins in `HERB_DEV_ALLOWED_ORIGINS`, separated by commas:

```bash
HERB_DEV_ALLOWED_ORIGINS=https://app.example.com,https://admin.example.com herb dev
```

This includes an application that reaches the dev server through a reverse proxy, because the proxy usually forwards the `Origin` of the page. List the origin of the page itself, such as `https://myapp.test`, and not the WebSocket URL.

The variable applies to both `herb dev` and a server started inside your application. The server refuses any other origin with `403 Forbidden` and logs it once.

## How It Works

1. **File watching**: monitors all `.html.erb`, `.html.herb`, and other template files for changes
2. **AST diffing**: when a file changes, diffs the old and new AST to determine what changed
3. **Smart patching**: for text and attribute changes, sends a patch that the client applies without reloading
4. **Reload fallback**: for structural changes (insertions, removals, ERB changes), tells the client to reload

## Architecture

The dev server consists of two parts:

- **Server** (`lib/herb/dev/`): Ruby WebSocket server that watches files and broadcasts changes
- **Client** (part of `@herb-tools/dev-tools`): connects to the server and applies DOM patches

## CLI Output

```
 🌿 Herb Dev Server

  ⚠️ Experimental: The dev server is experimental and may not work correctly in all cases.

  Herb:      0.11.3
  Project:   /path/to/project
  Config:    .herb.yml
  Files:     453 templates indexed
  WebSocket: ws://localhost:8592

  Ready! Watching for changes...

  Recent changes:

    20:13:40 ✓ patch  app/views/posts/show.html.erb (1 operation) [1 client]
                      #1 text changed [4, 8]
    20:13:45 ↻ reload app/views/posts/index.html.erb (2 operations) [1 client]
                      #1 node inserted [0, 3]
                      #2 text changed [0, 4]
```

## Links

- [Dev Tools (`@herb-tools/dev-tools`)](/projects/dev-tools)
