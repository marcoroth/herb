# Herb Dev Server

The Herb Dev Server watches template files and provides real-time hot-reloading during development via WebSocket.

> [!WARNING]
> The dev server is experimental and may not work correctly in all cases.

## Usage

```bash
herb dev [directory] [--host 127.0.0.1] [--port 8592]
```

The server starts watching all template files in the directory, diffs changes using the Herb diff engine, and broadcasts updates to connected clients.

## Listening Address <Badge type="tip" text="^0.11.4" />

The server listens on `127.0.0.1` by default, so only programs on the same machine can connect to it. Set `HERB_DEV_HOST` to the address of another interface to listen there, or to `0.0.0.0` to listen on all IPv4 interfaces:

```bash
HERB_DEV_HOST=0.0.0.0 herb dev
```

The variable applies to both `herb dev` and a server started inside your application. For `herb dev` you can also pass `--host`, which takes precedence over the variable.

The client connects to `localhost` unless the page names another address. When the server listens only on one specific address, such as `192.168.1.20`, the page has to name its URL in the `herb-dev-server-url` meta tag. `Herb::Dev::ServerEntry.non_localhost_url_for` looks up that URL for a project and returns `nil` when the client can use `localhost`. It also returns `nil` for an IPv6 address with a zone, such as `fe80::1%en0`, because browsers do not accept it in a URL.

Pass the lookup to the middleware that serves the page for a template that does not compile. The project path lets the client ignore a server that belongs to another project:

```ruby
require "herb/dev/server_entry"
require "herb/engine/runtime/error_page"

config.middleware.use Herb::Engine::Runtime::ErrorPage,
  dev_tools: "/assets/herb-dev-tools.js",
  dev_server_port: -> { Herb::Dev::ServerEntry.port_for(Rails.root.to_s) },
  dev_server_url: -> { Herb::Dev::ServerEntry.non_localhost_url_for(Rails.root.to_s) },
  project_path: Rails.root.to_s
```

ReActionView adds this middleware itself, so do not add it again in an application that uses ReActionView.

Every other page needs the tag in your layout. Use the URL that the server prints when it starts:

```html
<meta name="herb-dev-server-url" content="ws://192.168.1.20:8592" />
```

The server picks another port when `8592` is taken, so pass `--port` to `herb dev` to keep a URL you wrote by hand the same. The client ignores the tag when you pass `url`, `host` or `port` to [`HerbDevTools.start()`](/projects/dev-tools#options), so change the address there instead.

A page served over HTTPS cannot open a `ws://` connection to another address. Use a `wss://` URL through a reverse proxy as described in [Remote Development](#remote-development).

A server inside a container has to listen on `0.0.0.0` before a published port can reach it. Publish the port on the loopback interface of the host, so other machines still cannot connect:

```bash
docker run -e HERB_DEV_HOST=0.0.0.0 -p 127.0.0.1:8592:8592 my-app
```

::: warning
The dev server has no authentication. Any client that can reach the address can read your project path, templates and errors, so only listen on another interface when you trust its network.
:::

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
The dev server has no authentication. The allowed origins only restrict pages in a browser, and a client that sends no `Origin` header can still connect through the forwarded path and read your project path, templates and errors. Keep the application behind a VPN or require authentication for that path.

The server listens only on `127.0.0.1` by default, so other machines cannot bypass the proxy. The examples below work with that default. If you change the [listening address](#listening-address), block the dev server port in your firewall.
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
