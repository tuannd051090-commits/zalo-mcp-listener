import type { StoredMessage } from "./types.js";

type AiProvider = "gemini" | "openai" | "claude";

const DAEMON_URL = (process.env.ZALO_DAEMON_URL ?? "http://127.0.0.1:3456").replace(/\/+$/, "");
const API_TOKEN = process.env.ZALO_API_TOKEN?.trim() || "";
const PROVIDER = (process.env.AI_PROVIDER ?? "gemini").toLowerCase() as AiProvider;
const POLL_INTERVAL_MS = Number(process.env.AI_POLL_INTERVAL_MS ?? 4000);
const AUTO_REPLY = process.env.AI_AUTO_REPLY === "true";
const ALLOW_GROUPS = process.env.AI_ALLOW_GROUPS === "true";
const ALLOWED_THREADS = new Set(
  (process.env.AI_ALLOWED_THREADS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
);
const SYSTEM_PROMPT =
  process.env.AI_SYSTEM_PROMPT ??
  "Bạn là trợ lý AI quản lý tài khoản Zalo cá nhân. Hãy trả lời ngắn gọn, lịch sự, tự nhiên bằng tiếng Việt.";

async function daemonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${DAEMON_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(API_TOKEN ? { Authorization: `Bearer ${API_TOKEN}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(typeof data.error === "string" ? data.error : `HTTP ${res.status}`);
  }
  return data as T;
}

async function generateWithGemini(prompt: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      }),
    }
  );
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(data.error?.message ?? `Gemini HTTP ${res.status}`);
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
}

async function generateWithOpenAI(prompt: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  const baseUrl = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
    }),
  });
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(data.error?.message ?? `OpenAI HTTP ${res.status}`);
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

async function generateWithClaude(prompt: string): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  const model = process.env.CLAUDE_MODEL ?? "claude-3-5-sonnet-latest";

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 512,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const data = (await res.json()) as {
    content?: Array<{ text?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(data.error?.message ?? `Claude HTTP ${res.status}`);
  return data.content?.[0]?.text?.trim() ?? "";
}

async function askAi(prompt: string): Promise<string> {
  switch (PROVIDER) {
    case "openai":
      return generateWithOpenAI(prompt);
    case "claude":
      return generateWithClaude(prompt);
    case "gemini":
    default:
      return generateWithGemini(prompt);
  }
}

async function processUnread(): Promise<void> {
  const { messages } = await daemonFetch<{ messages: StoredMessage[] }>(
    "/api/messages?unreadOnly=true&includeSelf=false&limit=20"
  );
  if (!messages.length) return;

  for (const msg of messages) {
    await daemonFetch("/api/messages/read", {
      method: "POST",
      body: JSON.stringify({ messageIds: [msg.id] }),
    });

    if (msg.threadType === "group" && !ALLOW_GROUPS) {
      continue;
    }
    if (ALLOWED_THREADS.size > 0 && !ALLOWED_THREADS.has(msg.threadId)) {
      continue;
    }

    const historyRes = await daemonFetch<{ messages: StoredMessage[] }>(
      `/api/messages?threadId=${encodeURIComponent(msg.threadId)}&limit=10`
    );
    const contextLines = historyRes.messages
      .map((m) => `${m.isSelf ? "Tôi" : m.senderName}: ${m.content}`)
      .join("\n");

    const prompt = `Hội thoại Zalo (${msg.threadType === "group" ? "Nhóm" : "Cá nhân"} ${msg.threadId}):\n${contextLines}\n\nHãy soạn câu trả lời phù hợp cho tin nhắn mới nhất của ${msg.senderName}.`;

    const reply = await askAi(prompt);
    if (!reply) continue;

    if (AUTO_REPLY) {
      await daemonFetch("/api/messages/send", {
        method: "POST",
        body: JSON.stringify({
          threadId: msg.threadId,
          threadType: msg.threadType,
          message: reply,
        }),
      });
      console.log(`[AI Bridge:${PROVIDER}] Sent reply to ${msg.senderName} (${msg.threadId}): ${reply}`);
    } else {
      console.log(`[AI Bridge:${PROVIDER}] Draft for ${msg.senderName} (${msg.threadId}): ${reply}`);
    }
  }
}

async function main() {
  console.log(
    `[AI Bridge] Starting (provider=${PROVIDER}, autoReply=${AUTO_REPLY}, daemon=${DAEMON_URL})`
  );
  setInterval(() => {
    processUnread().catch((err) => {
      console.error("[AI Bridge] Poll error:", err instanceof Error ? err.message : err);
    });
  }, POLL_INTERVAL_MS);
}

main().catch((err) => {
  console.error("[AI Bridge] Fatal:", err);
  process.exit(1);
});
