import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { MessageFilter } from "./store.js";
import type { FriendSummary, GroupSummary, StoredMessage, ZaloStatus } from "./types.js";

export interface ZaloBackend {
  getStatus(): Promise<ZaloStatus>;
  startQRLogin(): Promise<ZaloStatus>;
  getMessages(filter: MessageFilter): Promise<StoredMessage[]>;
  markRead(options: { threadId?: string; messageIds?: string[] }): Promise<{ updated: number }>;
  sendMessage(params: {
    threadId: string;
    message: string;
    threadType?: "user" | "group";
    urgency?: 0 | 1 | 2;
  }): Promise<{ msgId: number | null; threadId: string; threadType: "user" | "group" }>;
  listFriends(query?: string, limit?: number): Promise<FriendSummary[]>;
  listGroups(query?: string, limit?: number): Promise<GroupSummary[]>;
  findUserByPhone(phoneNumber: string): Promise<Record<string, unknown>>;
}

function jsonText(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorText(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: `Error: ${msg}` }],
  };
}

export function createZaloMcpServer(backend: ZaloBackend): McpServer {
  const server = new McpServer({
    name: "zalo-mcp-listener",
    version: "1.0.0",
  });

  server.registerTool(
    "zalo_get_status",
    {
      title: "Get Zalo Connection Status",
      description:
        "Check whether the personal Zalo account is logged in, listener status, unread message count, and the local Web UI URL for QR login if not connected.",
    },
    async () => {
      try {
        const status = await backend.getStatus();
        // Omit large base64 QR image from MCP text output to keep context clean
        const { qrImageDataUrl: _qr, ...summary } = status;
        return jsonText({
          ...summary,
          hasQrReady: Boolean(_qr),
          qrLoginUrl: status.daemonUrl,
        });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerTool(
    "zalo_start_qr_login",
    {
      title: "Start Zalo QR Login",
      description:
        "Start a QR login session if Zalo is not connected yet, and return the local Web UI URL where the user can scan the QR code with their phone.",
    },
    async () => {
      try {
        const status = await backend.startQRLogin();
        const { qrImageDataUrl: _qr, ...summary } = status;
        return jsonText({
          ...summary,
          qrLoginUrl: status.daemonUrl,
          instruction: `Open ${status.daemonUrl} in a browser and scan the QR code with your Zalo mobile app.`,
        });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerTool(
    "zalo_get_messages",
    {
      title: "Get Zalo Messages",
      description:
        "Read recent personal and group Zalo messages captured by the listener. Can filter by threadId, threadType, unreadOnly, or sinceTimestamp.",
      inputSchema: {
        threadId: z.string().optional().describe("Filter by specific user or group threadId"),
        threadType: z.enum(["user", "group"]).optional().describe("Filter by 'user' or 'group'"),
        unreadOnly: z.boolean().optional().describe("If true, return only unread incoming messages"),
        includeSelf: z.boolean().optional().describe("Include messages sent by you (default: true)"),
        sinceTimestamp: z.number().optional().describe("Unix timestamp in ms to fetch messages after"),
        limit: z.number().int().min(1).max(500).optional().describe("Max messages to return (default: 50)"),
      },
    },
    async (args) => {
      try {
        const messages = await backend.getMessages(args);
        return jsonText({ count: messages.length, messages });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerTool(
    "zalo_mark_read",
    {
      title: "Mark Zalo Messages Read",
      description: "Mark captured Zalo messages as read in the local listener store (by threadId or messageIds).",
      inputSchema: {
        threadId: z.string().optional().describe("Mark all messages in this threadId as read"),
        messageIds: z.array(z.string()).optional().describe("Specific message IDs to mark as read"),
      },
    },
    async (args) => {
      try {
        const result = await backend.markRead(args);
        return jsonText(result);
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerTool(
    "zalo_send_message",
    {
      title: "Send Zalo Message",
      description:
        "Send a text message to a Zalo user or group. Use zalo_list_friends, zalo_list_groups, or zalo_find_user first if you need the threadId.",
      inputSchema: {
        threadId: z.string().describe("Target user ID or group ID"),
        message: z.string().min(1).describe("Text message content to send"),
        threadType: z.enum(["user", "group"]).optional().describe("'user' (default) or 'group'"),
        urgency: z
          .union([z.literal(0), z.literal(1), z.literal(2)])
          .optional()
          .describe("0 = Default, 1 = Important, 2 = Urgent"),
      },
    },
    async (args) => {
      try {
        const result = await backend.sendMessage(args);
        return jsonText({ ok: true, ...result });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerTool(
    "zalo_list_friends",
    {
      title: "List Zalo Friends",
      description: "List friends from the logged-in Zalo account, optionally filtered by name, phone, or userId.",
      inputSchema: {
        query: z.string().optional().describe("Search query (name, phone number, or userId)"),
        limit: z.number().int().min(1).max(200).optional().describe("Max friends to return (default: 50)"),
      },
    },
    async (args) => {
      try {
        const friends = await backend.listFriends(args.query, args.limit);
        return jsonText({ count: friends.length, friends });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerTool(
    "zalo_list_groups",
    {
      title: "List Zalo Groups",
      description: "List joined Zalo groups with groupId and name, optionally filtered by query.",
      inputSchema: {
        query: z.string().optional().describe("Search query (group name or groupId)"),
        limit: z.number().int().min(1).max(200).optional().describe("Max groups to return (default: 50)"),
      },
    },
    async (args) => {
      try {
        const groups = await backend.listGroups(args.query, args.limit);
        return jsonText({ count: groups.length, groups });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerTool(
    "zalo_find_user",
    {
      title: "Find Zalo User by Phone",
      description: "Look up a Zalo user profile and userId by phone number.",
      inputSchema: {
        phoneNumber: z.string().min(6).describe("Phone number to search (e.g. 0901234567 or +84901234567)"),
      },
    },
    async (args) => {
      try {
        const user = await backend.findUserByPhone(args.phoneNumber);
        return jsonText(user);
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.registerResource(
    "recent-messages",
    "zalo://messages/recent",
    {
      title: "Recent Zalo Messages",
      description: "The 50 most recent Zalo messages captured by the listener.",
      mimeType: "application/json",
    },
    async () => {
      const messages = await backend.getMessages({ limit: 50 });
      return {
        contents: [
          {
            uri: "zalo://messages/recent",
            mimeType: "application/json",
            text: JSON.stringify(messages, null, 2),
          },
        ],
      };
    }
  );

  return server;
}
