/**
 * MCP server wiring (official @modelcontextprotocol/sdk) for stdio and loopback HTTP.
 */
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Logger } from "../logger.js";
import { allowedHostHeaders, allowedOrigins, assertBindHostAllowed, isAllowedHostHeader, isAllowedOrigin } from "./http-guard.js";
import { safeErrorMessage } from "./sanitize.js";
import { TOOL_METADATA, TOOL_NAMES, inputSchemas, runTool, type ToolContext } from "./tools.js";

export const SERVER_NAME = "chartbridge-mcp";
export const SERVER_VERSION = "0.1.0";

export function createMcpServer(ctx: ToolContext, log?: Logger): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        "ChartBridge MCP exposes the user's own health records (Epic SMART on FHIR R4 and Google Health v4) " +
        "from a local encrypted cache via read-only tools. It is not a medical device; do not present output as medical advice.",
    },
  );

  for (const name of TOOL_NAMES) {
    server.registerTool(
      name,
      {
        title: TOOL_METADATA[name].title,
        description: TOOL_METADATA[name].description,
        inputSchema: inputSchemas[name],
        annotations: {
          title: TOOL_METADATA[name].title,
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (args: unknown) => {
        const started = Date.now();
        try {
          const result = runTool(name, ctx, args) as Record<string, unknown>;
          // Log tool name and timing only — never arguments or results (may contain PHI).
          log?.debug("tool call ok", { tool: name, ms: Date.now() - started });
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          };
        } catch (err) {
          log?.warn("tool call failed", { tool: name, ms: Date.now() - started, error: safeErrorMessage(err) });
          return { content: [{ type: "text" as const, text: safeErrorMessage(err) }], isError: true };
        }
      },
    );
  }
  return server;
}

export async function startStdio(ctx: ToolContext, log: Logger): Promise<McpServer> {
  const server = createMcpServer(ctx, log);
  await server.connect(new StdioServerTransport());
  log.info("ChartBridge MCP listening on stdio");
  return server;
}

export interface HttpOptions {
  host: string;
  port: number;
  allowNonLoopback?: boolean;
  /** Extra Host header values permitted when explicitly overriding loopback. */
  extraAllowedHosts?: string[];
  maxBodyBytes?: number;
}

async function readJsonBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("Request body too large");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/**
 * Stateless Streamable HTTP transport on loopback. A fresh server/transport pair handles
 * each request (recommended pattern for stateless mode).
 */
export async function startHttp(ctx: ToolContext, log: Logger, opts: HttpOptions): Promise<HttpServer> {
  assertBindHostAllowed(opts.host, Boolean(opts.allowNonLoopback), log);
  const maxBody = opts.maxBodyBytes ?? 1_000_000;

  const httpServer = createHttpServer(async (req, res) => {
    const port = (httpServer.address() as { port: number }).port;
    const extra = opts.extraAllowedHosts ?? [];
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (!isAllowedHostHeader(req.headers.host, port, extra) || !isAllowedOrigin(req.headers.origin, port)) {
      res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Forbidden host or origin" }));
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/mcp") {
      res.writeHead(404, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Not found" }));
      return;
    }
    if (req.method !== "POST") {
      // Stateless mode: no server-initiated SSE stream or session deletion.
      res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(
        JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }),
      );
      return;
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, maxBody);
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" }).end(
        JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }),
      );
      return;
    }

    const server = createMcpServer(ctx, log);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: [...allowedHostHeaders(port), ...extra],
      allowedOrigins: allowedOrigins(port),
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      log.error("HTTP request handling failed", { error: safeErrorMessage(err) });
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" }).end(
          JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null }),
        );
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(opts.port, opts.host, () => resolve());
  });
  const port = (httpServer.address() as { port: number }).port;
  log.info("ChartBridge MCP listening on loopback HTTP", { url: `http://${opts.host}:${port}/mcp` });
  return httpServer;
}
