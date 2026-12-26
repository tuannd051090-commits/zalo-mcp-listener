import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { LocalStore } from "./store.js";
import { ZaloManager } from "./zalo-manager.js";
import { createZaloMcpServer, type ZaloBackend } from "./mcp-tools.js";
import type { ThreadKind } from "./types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.ZALO_DAEMON_PORT ?? 3456);
const HOST = process.env.ZALO_DAEMON_HOST ?? "127.0.0.1";
const DATA_DIR = process.env.ZALO_DATA_DIR ?? path.resolve(__dirname, "..", "data");
const MAX_MESSAGES = Number(process.env.ZALO_MAX_MESSAGES ?? 500);
const API_TOKEN = process.env.ZALO_API_TOKEN?.trim() || "";
const DAEMON_URL = `http://${HOST}:${PORT}`;

const store = new LocalStore(DATA_DIR, MAX_MESSAGES);
const zalo = new ZaloManager(store, DAEMON_URL);

const backend: ZaloBackend = {
  getStatus: async () => zalo.getStatus(),
  startQRLogin: async () => zalo.startQRLogin(),
  getMessages: async (filter) => store.getMessages(filter),
  markRead: async (options) => ({ updated: store.markRead(options) }),
  sendMessage: async (params) => zalo.sendMessage(params),
  listFriends: async (query, limit) => zalo.listFriends(query, limit),
  listGroups: async (query, limit) => zalo.listGroups(query, limit),
  findUserByPhone: async (phoneNumber) => zalo.findUserByPhone(phoneNumber),
};

const app = express();
app.use(express.json({ limit: "2mb" }));

// CORS for browser/remote MCP clients (ChatGPT, Claude, etc.)
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, mcp-session-id");
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

// Optional Bearer token protection for /api/* and /mcp when exposed via tunnel
app.use((req, res, next) => {
  if (!API_TOKEN) return next();
  if (!req.path.startsWith("/api/") && req.path !== "/mcp") return next();
  const isForwarded = Boolean(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"]);
  const remoteIp = req.socket.remoteAddress ?? "";
  const isDirectLocal = !isForwarded && (remoteIp === "127.0.0.1" || remoteIp === "::1" || remoteIp === "::ffff:127.0.0.1");
  if (isDirectLocal) return next();
  const auth = req.headers.authorization ?? "";
  const queryToken = typeof req.query.token === "string" ? req.query.token : "";
  if (auth === `Bearer ${API_TOKEN}` || queryToken === API_TOKEN) {
    return next();
  }
  res.status(401).json({ error: "Unauthorized: invalid or missing Bearer token" });
});

// Serve Web UI for QR Login & Live Monitor
const publicDir = path.resolve(__dirname, "..", "public");
app.use(express.static(publicDir));

// OpenAPI 3.1 spec for ChatGPT Custom GPT Actions / external HTTP agents
app.get("/openapi.json", (req, res) => {
  const baseUrl = `${req.protocol}://${req.get("host") ?? `${HOST}:${PORT}`}`;
  res.json({
    openapi: "3.1.0",
    info: {
      title: "Zalo Personal Listener API",
      version: "1.0.0",
      description: "Read incoming personal Zalo messages and send replies via Zalo Web listener.",
    },
    servers: [{ url: baseUrl }],
    paths: {
      "/api/status": {
        get: {
          operationId: "getZaloStatus",
          summary: "Get Zalo login and listener status",
          responses: { "200": { description: "Status object" } },
        },
      },
      "/api/messages": {
        get: {
          operationId: "getZaloMessages",
          summary: "List recent or unread Zalo messages",
          parameters: [
            { name: "threadId", in: "query", schema: { type: "string" } },
            { name: "threadType", in: "query", schema: { type: "string", enum: ["user", "group"] } },
            { name: "unreadOnly", in: "query", schema: { type: "boolean" } },
            { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
          ],
          responses: { "200": { description: "List of messages" } },
        },
      },
      "/api/messages/send": {
        post: {
          operationId: "sendZaloMessage",
          summary: "Send a text message to a Zalo user or group",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["threadId", "message"],
                  properties: {
                    threadId: { type: "string" },
                    message: { type: "string" },
                    threadType: { type: "string", enum: ["user", "group"], default: "user" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Message sent" } },
        },
      },
      "/api/friends": {
        get: {
          operationId: "listZaloFriends",
          summary: "Search or list Zalo friends",
          parameters: [{ name: "query", in: "query", schema: { type: "string" } }],
          responses: { "200": { description: "Friends list" } },
        },
      },
      "/api/groups": {
        get: {
          operationId: "listZaloGroups",
          summary: "Search or list Zalo groups",
          parameters: [{ name: "query", in: "query", schema: { type: "string" } }],
          responses: { "200": { description: "Groups list" } },
        },
      },
      "/api/users/find": {
        get: {
          operationId: "findZaloUserByPhone",
          summary: "Find a Zalo user by phone number",
          parameters: [{ name: "phone", in: "query", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "User profile" } },
        },
      },
    },
  });
});

// REST API endpoints (used by Web UI and mcp-stdio bridge)
app.get("/api/status", (_req, res) => {
  res.json(zalo.getStatus());
});

app.post("/api/login/qr", async (_req, res) => {
  try {
    const status = await zalo.startQRLogin();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/login/cancel", (_req, res) => {
  zalo.cancelQRLogin();
  res.json(zalo.getStatus());
});

app.post("/api/logout", async (_req, res) => {
  try {
    await zalo.logout(true);
    res.json(zalo.getStatus());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/api/messages", (req, res) => {
  const threadId = typeof req.query.threadId === "string" ? req.query.threadId : undefined;
  const threadType =
    req.query.threadType === "user" || req.query.threadType === "group"
      ? (req.query.threadType as ThreadKind)
      : undefined;
  const unreadOnly = req.query.unreadOnly === "true";
  const includeSelf = req.query.includeSelf !== "false";
  const sinceTimestamp = req.query.sinceTimestamp ? Number(req.query.sinceTimestamp) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 50;

  const messages = store.getMessages({
    threadId,
    threadType,
    unreadOnly,
    includeSelf,
    sinceTimestamp,
    limit,
  });
  res.json({ count: messages.length, messages });
});

app.post("/api/messages/read", (req, res) => {
  const { threadId, messageIds } = req.body ?? {};
  const updated = store.markRead({ threadId, messageIds });
  res.json({ updated });
});

app.post("/api/messages/send", async (req, res) => {
  try {
    const { threadId, message, threadType, urgency } = req.body ?? {};
    if (!threadId || !message) {
      res.status(400).json({ error: "threadId and message are required" });
      return;
    }
    const result = await zalo.sendMessage({ threadId, message, threadType, urgency });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/api/friends", async (req, res) => {
  try {
    const query = typeof req.query.query === "string" ? req.query.query : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const friends = await zalo.listFriends(query, limit);
    res.json({ count: friends.length, friends });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/api/groups", async (req, res) => {
  try {
    const query = typeof req.query.query === "string" ? req.query.query : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const groups = await zalo.listGroups(query, limit);
    res.json({ count: groups.length, groups });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/api/users/find", async (req, res) => {
  try {
    const phone = typeof req.query.phone === "string" ? req.query.phone : "";
    if (!phone) {
      res.status(400).json({ error: "phone query param is required" });
      return;
    }
    const user = await zalo.findUserByPhone(phone);
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Server-Sent Events stream for Web UI live updates
app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent("status", zalo.getStatus());

  const onStatus = (status: unknown) => sendEvent("status", status);
  const onMessage = (msg: unknown) => sendEvent("message", msg);

  zalo.on("status", onStatus);
  zalo.on("message", onMessage);

  req.on("close", () => {
    zalo.off("status", onStatus);
    zalo.off("message", onMessage);
  });
});

// Streamable HTTP MCP endpoint (/mcp) for AI Desktop apps that support HTTP MCP
const mcpTransports = new Map<string, StreamableHTTPServerTransport>();

app.post("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  let transport: StreamableHTTPServerTransport | undefined;

  if (sessionId && mcpTransports.has(sessionId)) {
    transport = mcpTransports.get(sessionId);
  } else if (!sessionId && isInitializeRequest(req.body)) {
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        if (transport) {
          mcpTransports.set(sid, transport);
        }
      },
    });
    transport.onclose = () => {
      if (transport?.sessionId) {
        mcpTransports.delete(transport.sessionId);
      }
    };
    const mcpServer = createZaloMcpServer(backend);
    await mcpServer.connect(transport);
  } else {
    res.status(400).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Bad Request: No valid MCP session ID" },
      id: null,
    });
    return;
  }

  await transport!.handleRequest(req, res, req.body);
});

app.get("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  const transport = sessionId ? mcpTransports.get(sessionId) : undefined;
  if (!transport) {
    res.status(400).send("Invalid or missing MCP session ID");
    return;
  }
  await transport.handleRequest(req, res);
});

app.delete("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  const transport = sessionId ? mcpTransports.get(sessionId) : undefined;
  if (!transport) {
    res.status(400).send("Invalid or missing MCP session ID");
    return;
  }
  await transport.handleRequest(req, res);
});

function openBrowser(url: string): void {
  if (process.env.ZALO_NO_OPEN === "true") return;
  try {
    if (process.platform === "win32") {
      execFile("cmd", ["/c", "start", "", url], { windowsHide: true }, () => {});
    } else if (process.platform === "darwin") {
      execFile("open", [url], () => {});
    } else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
      execFile("xdg-open", [url], () => {});
    }
  } catch {
    // Ignore if running in headless environment
  }
}

async function main() {
  app.listen(PORT, HOST, async () => {
    console.log(`[Zalo MCP Listener] Web QR UI & API listening at ${DAEMON_URL}`);
    console.log(`[Zalo MCP Listener] Streamable HTTP MCP endpoint: ${DAEMON_URL}/mcp`);
    console.log(`[Zalo MCP Listener] Data directory: ${DATA_DIR}`);

    const autoLoggedIn = await zalo.tryAutoLogin();
    if (autoLoggedIn) {
      const status = zalo.getStatus();
      console.log(`[Zalo MCP Listener] Auto-logged in as ${status.account?.name} (${status.account?.uid})`);
    } else {
      console.log(`[Zalo MCP Listener] No active session. Opening ${DAEMON_URL} to scan QR code...`);
      openBrowser(DAEMON_URL);
    }
  });
}

main().catch((err) => {
  console.error("[Zalo MCP Listener] Fatal error:", err);
  process.exit(1);
});
