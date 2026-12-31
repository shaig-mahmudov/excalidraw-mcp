import { createMcpHandler } from "mcp-handler";
import crypto from "node:crypto";
import path from "node:path";
import { createVercelStore } from "../src/checkpoint-store.js";
import { registerTools } from "../src/server.js";

const store = createVercelStore();

const mcpHandler = createMcpHandler(
  (server) => {
    const distDir = path.join(process.cwd(), "dist");
    registerTools(server, distDir, store);
  },
  { serverInfo: { name: "Excalidraw", version: "1.0.0" } },
  { basePath: "", maxDuration: 60, sessionIdGenerator: undefined },
);

function timingSafeCompare(expected: string, provided: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function isAuthorized(request: Request, url: URL): boolean {
  const expectedToken = process.env.MCP_AUTH_TOKEN?.trim();
  if (!expectedToken) {
    return true;
  }

  // 1. Check query parameter (?token=...) for clients that don't support static Bearer headers (e.g. Gemini Web App)
  const queryToken = url.searchParams.get("token")?.trim();
  if (queryToken && timingSafeCompare(expectedToken, queryToken)) {
    return true;
  }

  // 2. Fallback to Authorization: Bearer <token> header for standard HTTP/curl clients
  const authHeader = request.headers.get("authorization");
  const match = authHeader?.match(/^Bearer\s+(.+)$/i);
  if (match && timingSafeCompare(expectedToken, match[1].trim())) {
    return true;
  }

  return false;
}

// Wrap to support both /mcp and /api/mcp (backward compat) and optional token auth
const handler = async (request: Request) => {
  const url = new URL(request.url);

  if (!isAuthorized(request, url)) {
    // Return 403 without WWW-Authenticate header so OAuth-only clients (e.g. Gemini Web App)
    // don't treat this as an unsupported OAuth challenge.
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Forbidden" },
        id: null,
      }),
      {
        status: 403,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }

  if (url.pathname.startsWith("/api/")) {
    url.pathname = url.pathname.replace("/api/", "/");
    return mcpHandler(new Request(url.toString(), request));
  }
  return mcpHandler(request);
};

export { handler as GET, handler as POST, handler as DELETE };
