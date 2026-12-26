import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createZaloMcpServer, type ZaloBackend } from "./mcp-tools.js";
import type { MessageFilter } from "./store.js";
import type { FriendSummary, GroupSummary, StoredMessage, ZaloStatus } from "./types.js";

const DAEMON_URL = (process.env.ZALO_DAEMON_URL ?? "http://127.0.0.1:3456").replace(/\/+$/, "");
const API_TOKEN = process.env.ZALO_API_TOKEN?.trim() || "";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${DAEMON_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(API_TOKEN ? { Authorization: `Bearer ${API_TOKEN}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Cannot reach Zalo Listener Daemon at ${DAEMON_URL} (${detail}). Start it first with "npm run start" or "npm run dev".`
    );
  }

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.error === "string" ? data.error : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

const httpBackend: ZaloBackend = {
  getStatus: () => requestJson<ZaloStatus>("/api/status"),
  startQRLogin: () => requestJson<ZaloStatus>("/api/login/qr", { method: "POST" }),
  getMessages: async (filter: MessageFilter) => {
    const params = new URLSearchParams();
    if (filter.threadId) params.set("threadId", filter.threadId);
    if (filter.threadType) params.set("threadType", filter.threadType);
    if (filter.unreadOnly !== undefined) params.set("unreadOnly", String(filter.unreadOnly));
    if (filter.includeSelf !== undefined) params.set("includeSelf", String(filter.includeSelf));
    if (filter.sinceTimestamp !== undefined) params.set("sinceTimestamp", String(filter.sinceTimestamp));
    if (filter.limit !== undefined) params.set("limit", String(filter.limit));
    const qs = params.toString();
    const res = await requestJson<{ messages: StoredMessage[] }>(`/api/messages${qs ? `?${qs}` : ""}`);
    return res.messages;
  },
  markRead: (options) =>
    requestJson<{ updated: number }>("/api/messages/read", {
      method: "POST",
      body: JSON.stringify(options),
    }),
  sendMessage: (params) =>
    requestJson<{ msgId: number | null; threadId: string; threadType: "user" | "group" }>(
      "/api/messages/send",
      {
        method: "POST",
        body: JSON.stringify(params),
      }
    ),
  listFriends: async (query, limit) => {
    const params = new URLSearchParams();
    if (query) params.set("query", query);
    if (limit !== undefined) params.set("limit", String(limit));
    const qs = params.toString();
    const res = await requestJson<{ friends: FriendSummary[] }>(`/api/friends${qs ? `?${qs}` : ""}`);
    return res.friends;
  },
  listGroups: async (query, limit) => {
    const params = new URLSearchParams();
    if (query) params.set("query", query);
    if (limit !== undefined) params.set("limit", String(limit));
    const qs = params.toString();
    const res = await requestJson<{ groups: GroupSummary[] }>(`/api/groups${qs ? `?${qs}` : ""}`);
    return res.groups;
  },
  findUserByPhone: (phoneNumber) =>
    requestJson<Record<string, unknown>>(`/api/users/find?phone=${encodeURIComponent(phoneNumber)}`),
};

async function main() {
  const server = createZaloMcpServer(httpBackend);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[zalo-mcp] Stdio MCP server connected (daemon: ${DAEMON_URL})`);
}

main().catch((err) => {
  console.error("[zalo-mcp] Fatal error:", err);
  process.exit(1);
});
