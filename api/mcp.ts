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

function extractToken(request: Request, url: URL): string | null {
  const queryToken = url.searchParams.get("token")?.trim();
  if (queryToken) {
    return queryToken;
  }

  const authHeader = request.headers.get("authorization");
  const match = authHeader?.match(/^Bearer\s+(.+)$/i);
  if (match) {
    return match[1].trim();
  }

  return null;
}

function isAuthorized(request: Request, url: URL): boolean {
  const expectedToken = process.env.MCP_AUTH_TOKEN?.trim();
  if (!expectedToken) {
    return true;
  }

  const providedToken = extractToken(request, url);
  if (!providedToken) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedToken, "utf8");
  const providedBuf = Buffer.from(providedToken, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

// Wrap to support both /mcp and /api/mcp (backward compat) and optional token auth (?token= or Bearer)
const handler = async (request: Request) => {
  const url = new URL(request.url);

  if (!isAuthorized(request, url)) {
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

  let needsRewrite = false;
  if (url.pathname.startsWith("/api/")) {
    url.pathname = url.pathname.replace("/api/", "/");
    needsRewrite = true;
  }
  if (url.searchParams.has("token")) {
    url.searchParams.delete("token");
    needsRewrite = true;
  }

  if (needsRewrite) {
    return mcpHandler(new Request(url.toString(), request));
  }
  return mcpHandler(request);
};

export { handler as GET, handler as POST, handler as DELETE };
