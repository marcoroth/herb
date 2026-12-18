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
- pages served from `localhost`, any `*.localhost` or `*.test` host, `127.0.0.1` or `[::1]`, on any port

When your application runs on another host, list its origins in `HERB_DEV_ALLOWED_ORIGINS`, separated by commas:

```bash
HERB_DEV_ALLOWED_ORIGINS=https://app.example.com,https://admin.example.com herb dev
```

Use `*.` to allow every subdomain of a domain, for example when each tenant has its own. The scheme and port still have to match, and the domain itself has to be listed separately:

```bash
HERB_DEV_ALLOWED_ORIGINS=http://lvh.me:3000,http://*.lvh.me:3000 herb dev
```

Only use a wildcard for a domain you trust completely, since every page on it can read your templates.

The list also has to include the origin of an application that reaches the dev server through a reverse proxy, because the proxy usually forwards the `Origin` of the page. List the origin of the page itself, such as `https://dev.example.com`, and not the WebSocket URL.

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

## Remote Development <Badge type="tip" text="^0.11.4" />

The client connects to `ws://localhost:8592` by default, which only works when the browser runs on the same machine as the dev server. When you open your application from another machine, forward a path on the application's own host to the dev server. The connection then uses the same host and certificate as the page.

::: warning Only use this on a network you trust
The dev server has no authentication. The allowed origins only restrict pages in a browser, and a client that sends no `Origin` header can still connect and read your project path, templates and errors. The server also listens on all network interfaces, so other machines may reach its port without going through the proxy.

Keep the application behind a VPN or require authentication for the forwarded path, and block the dev server port in your firewall.
:::

The examples below serve an application running on port 3000 at `https://dev.example.com` and forward `/__herb` to the dev server.

With Caddy:

```
dev.example.com {
  handle /__herb {
    reverse_proxy 127.0.0.1:8592
  }

  handle {
    reverse_proxy 127.0.0.1:3000
  }
}
```

With nginx, inside the `server` block of your application:

```nginx
location /__herb {
  proxy_pass http://127.0.0.1:8592;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_read_timeout 1h;
}
```

The longer `proxy_read_timeout` keeps nginx from closing the connection after 60 seconds without a template change.

Then start the dev server with the origin of the page in its [allowed origins](#allowed-origins), since it refuses pages from other hosts by default. Pass the port as well, because `herb dev` picks another one when a different project already uses `8592`, and the proxy would then forward to the wrong server:

```bash
HERB_DEV_ALLOWED_ORIGINS=https://dev.example.com herb dev --port 8592
```

To use another port, change it in both the command and the proxy configuration.

Finally, point the client at the forwarded path with a meta tag in the `<head>` of your layout:

```html
<meta name="herb-dev-server-url" content="wss://dev.example.com/__herb" />
```

If you start the dev tools yourself, you can pass the same URL as the [`url` option](/projects/dev-tools#options) instead.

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
