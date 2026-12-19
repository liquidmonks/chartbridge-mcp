# MCP client configuration

ChartBridge runs as a local subprocess over **stdio** by default. Use absolute paths. AI clients don't launch servers from your repo folder, so point `CHARTBRIDGE_ENV_FILE` at your `.env`.

Before connecting a client, run `auth` and `sync` once from a terminal (see [epic-sandbox.md](./epic-sandbox.md)). MCP tools read only from the local cache and never make network calls themselves.

## Claude Desktop / Claude Code

`claude_desktop_config.json` (or a project-level `.mcp.json`):

```json
{
  "mcpServers": {
    "chartbridge": {
      "command": "node",
      "args": ["/absolute/path/to/chartbridge-mcp/dist/index.js", "serve"],
      "env": { "CHARTBRIDGE_ENV_FILE": "/absolute/path/to/chartbridge-mcp/.env" }
    }
  }
}
```

## OpenAI Codex

`~/.codex/config.toml`:

```toml
[mcp_servers.chartbridge]
command = "node"
args = ["/absolute/path/to/chartbridge-mcp/dist/index.js", "serve"]
env = { CHARTBRIDGE_ENV_FILE = "/absolute/path/to/chartbridge-mcp/.env" }
```

## Google Antigravity

Add to your MCP config (`mcp_config.json`):

```json
{
  "mcpServers": {
    "chartbridge": {
      "command": "node",
      "args": ["/absolute/path/to/chartbridge-mcp/dist/index.js", "serve"],
      "env": { "CHARTBRIDGE_ENV_FILE": "/absolute/path/to/chartbridge-mcp/.env" }
    }
  }
}
```

## Optional: loopback HTTP

```bash
node dist/index.js serve --http --port 3333
# → http://127.0.0.1:3333/mcp  (stateless Streamable HTTP, JSON responses)
```

- Binds to `127.0.0.1` only. Binding to any other interface is refused unless you pass `--allow-non-loopback`, which logs a loud warning. Don't do this on shared networks.
- Requests with a non-loopback `Host` header or a foreign `Origin` are rejected (DNS-rebinding protection).
