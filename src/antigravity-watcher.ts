import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { StoredMessage } from "./types.js";

export interface WatcherConfig {
  daemonUrl: string;
  apiToken: string;
  lsAddress: string;
  csrfToken: string;
  projectId?: string;
  model: string;
  pollIntervalMs: number;
  allowGroups: boolean;
  allowedThreads: Set<string>;
  autoReply: boolean;
  markReadOnDispatch: boolean;
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function loadDotEnvIfPresent(envPath = path.join(REPO_ROOT, ".env")): void {
  const target = fs.existsSync(envPath) ? envPath : path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(target)) return;
  const lines = fs.readFileSync(target, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

export function filterIncomingMessages(
  messages: StoredMessage[],
  processedIds: Set<string>,
  options: { allowGroups: boolean; allowedThreads: Set<string> }
): StoredMessage[] {
  return messages.filter((msg) => {
    if (msg.isSelf) return false;
    if (processedIds.has(msg.id)) return false;
    if (msg.threadType === "group" && !options.allowGroups) return false;
    if (options.allowedThreads.size > 0 && !options.allowedThreads.has(msg.threadId)) return false;
    return true;
  });
}

export function buildAntigravityPrompt(messages: StoredMessage[], autoReply: boolean): {
  title: string;
  promptText: string;
} {
  const first = messages[0];
  const uniqueSenders = Array.from(new Set(messages.map((m) => m.senderName)));
  const title =
    messages.length === 1
      ? `Zalo: ${first.senderName}`
      : `Zalo: ${uniqueSenders.slice(0, 2).join(", ")} (${messages.length} tin mới)`;

  const formatted = messages
    .map((m) => {
      const kind = m.threadType === "group" ? "Nhóm" : "Cá nhân";
      const time = new Date(m.timestamp).toLocaleString("vi-VN");
      return `- [${time}] (${kind} | threadId: ${m.threadId} | msgId: ${m.id}) **${m.senderName}**: ${m.content}`;
    })
    .join("\n");

  const instruction = autoReply
    ? "Hãy dùng MCP tool `zalo_get_messages` để xem thêm ngữ cảnh hội thoại nếu cần, sau đó dùng `zalo_send_message` để trả lời phù hợp và `zalo_mark_read` để đánh dấu đã đọc."
    : "Hãy dùng MCP tool `zalo_get_messages` để xem thêm ngữ cảnh nếu cần, tóm tắt ngắn gọn nội dung và đề xuất câu trả lời để tôi duyệt (KHÔNG tự ý gọi `zalo_send_message` trừ khi tin nhắn yêu cầu khẩn cấp rõ ràng).";

  const promptText = `Có ${messages.length} tin nhắn Zalo mới vừa đến:\n\n${formatted}\n\n${instruction}`;
  return { title, promptText };
}

async function daemonFetch<T>(config: WatcherConfig, apiPath: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${config.daemonUrl}${apiPath}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(config.apiToken ? { Authorization: `Bearer ${config.apiToken}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(typeof data.error === "string" ? data.error : `Daemon HTTP ${res.status}`);
  }
  return data as T;
}

export async function createAntigravityConversation(
  config: WatcherConfig,
  title: string,
  promptText: string
): Promise<string> {
  const url = `http://${config.lsAddress}/product.v1.ConversationService/CreateConversation`;
  const body: Record<string, unknown> = {
    title,
    model: config.model,
    tags: ["zalo-event"],
    prompt: [{ text: promptText }],
  };
  if (config.projectId) {
    body.projectId = config.projectId;
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Connect-Protocol-Version": "1",
      "x-antigravity-csrf-token": config.csrfToken,
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Antigravity ConversationService HTTP ${res.status}: ${text}`);
  }

  try {
    const json = JSON.parse(text) as { conversation?: { id?: string } };
    return json.conversation?.id ?? "created";
  } catch {
    return "created";
  }
}

export function readConfigFromEnv(): WatcherConfig {
  return {
    daemonUrl: (process.env.ZALO_DAEMON_URL ?? "http://127.0.0.1:3456").replace(/\/+$/, ""),
    apiToken: process.env.ZALO_API_TOKEN?.trim() ?? "",
    lsAddress: process.env.ANTIGRAVITY_LS_ADDRESS?.trim() ?? "",
    csrfToken: process.env.ANTIGRAVITY_CSRF_TOKEN?.trim() ?? "",
    projectId: process.env.ANTIGRAVITY_PROJECT_ID?.trim() || undefined,
    model: process.env.AGY_MODEL?.trim() || "flash",
    pollIntervalMs: Math.max(1000, Number(process.env.AGY_POLL_INTERVAL_MS ?? 3000)),
    allowGroups: process.env.AGY_ALLOW_GROUPS !== "false",
    allowedThreads: new Set(
      (process.env.AGY_ALLOWED_THREADS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    ),
    autoReply: process.env.AGY_AUTO_REPLY === "true",
    markReadOnDispatch: process.env.AGY_MARK_READ_ON_DISPATCH !== "false",
  };
}

async function main() {
  loadDotEnvIfPresent();
  const config = readConfigFromEnv();

  if (!config.lsAddress || !config.csrfToken) {
    console.error(
      "[Antigravity Watcher] Missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN.\n" +
        "Run this watcher from Antigravity's terminal (where these env vars are injected automatically), " +
        "or copy their values into .env."
    );
    process.exit(1);
  }

  console.log(
    `[Antigravity Watcher] Listening for unread Zalo messages at ${config.daemonUrl} (poll=${config.pollIntervalMs}ms, model=${config.model}, autoReply=${config.autoReply})`
  );

  const processedIds = new Set<string>();
  let busy = false;

  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const res = await daemonFetch<{ messages: StoredMessage[] }>(
        config,
        "/api/messages?unreadOnly=true&includeSelf=false&limit=20"
      );
      const fresh = filterIncomingMessages(res.messages ?? [], processedIds, {
        allowGroups: config.allowGroups,
        allowedThreads: config.allowedThreads,
      });

      if (fresh.length === 0) return;

      for (const m of fresh) {
        processedIds.add(m.id);
      }

      if (config.markReadOnDispatch) {
        await daemonFetch(config, "/api/messages/read", {
          method: "POST",
          body: JSON.stringify({ messageIds: fresh.map((m) => m.id) }),
        });
      }

      const { title, promptText } = buildAntigravityPrompt(fresh, config.autoReply);
      const convId = await createAntigravityConversation(config, title, promptText);
      console.log(
        `[Antigravity Watcher] Dispatched ${fresh.length} message(s) -> Antigravity conversation: ${convId}`
      );
    } catch (err) {
      console.error(
        "[Antigravity Watcher] Error:",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      busy = false;
    }
  };

  await tick();
  setInterval(tick, config.pollIntervalMs);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]).endsWith("antigravity-watcher.js");
if (isDirectRun) {
  main().catch((err) => {
    console.error("[Antigravity Watcher] Fatal:", err);
    process.exit(1);
  });
}
