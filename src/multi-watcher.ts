import { execFile } from "node:child_process";
import path from "node:path";
import {
  buildAntigravityPrompt,
  createAntigravityConversation,
  filterIncomingMessages,
  loadDotEnvIfPresent,
  readConfigFromEnv,
} from "./antigravity-watcher.js";
import type { StoredMessage } from "./types.js";

export type WatchTarget = "antigravity" | "chatgpt-api" | "claude-api" | "desktop-notify";

export interface MultiWatcherConfig {
  targets: WatchTarget[];
  daemonUrl: string;
  apiToken: string;
  pollIntervalMs: number;
  allowGroups: boolean;
  allowedThreads: Set<string>;
  autoReply: boolean;
  markReadOnDispatch: boolean;
  systemPrompt: string;
  openWebApp: "none" | "chatgpt" | "claude";
  openaiApiKey: string;
  openaiModel: string;
  openaiBaseUrl: string;
  anthropicApiKey: string;
  claudeModel: string;
}

export function parseTargets(raw: string | undefined): WatchTarget[] {
  const valid = new Set<WatchTarget>(["antigravity", "chatgpt-api", "claude-api", "desktop-notify"]);
  const parsed = (raw ?? "desktop-notify")
    .split(",")
    .map((s) => s.trim().toLowerCase() as WatchTarget)
    .filter((t) => valid.has(t));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : ["desktop-notify"];
}

export function readMultiConfig(): MultiWatcherConfig {
  const base = readConfigFromEnv();
  const openRaw = (process.env.WATCH_OPEN_APP ?? "none").trim().toLowerCase();
  const openWebApp = openRaw === "chatgpt" || openRaw === "claude" ? openRaw : "none";

  return {
    targets: parseTargets(process.env.WATCH_TARGETS),
    daemonUrl: base.daemonUrl,
    apiToken: base.apiToken,
    pollIntervalMs: base.pollIntervalMs,
    allowGroups: base.allowGroups,
    allowedThreads: base.allowedThreads,
    autoReply: process.env.WATCH_AUTO_REPLY === "true" || base.autoReply,
    markReadOnDispatch: base.markReadOnDispatch,
    systemPrompt:
      process.env.AI_SYSTEM_PROMPT ??
      "Bạn là trợ lý AI quản lý tài khoản Zalo cá nhân. Trả lời ngắn gọn, lịch sự bằng tiếng Việt.",
    openWebApp,
    openaiApiKey: process.env.OPENAI_API_KEY?.trim() ?? "",
    openaiModel: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    openaiBaseUrl: (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
    anthropicApiKey: process.env.ANTHROPIC_API_KEY?.trim() ?? "",
    claudeModel: process.env.CLAUDE_MODEL?.trim() || "claude-3-5-sonnet-latest",
  };
}

async function daemonFetch<T>(config: MultiWatcherConfig, apiPath: string, init?: RequestInit): Promise<T> {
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

async function callChatGPTApi(config: MultiWatcherConfig, prompt: string): Promise<string> {
  if (!config.openaiApiKey) {
    throw new Error("OPENAI_API_KEY is not set in .env");
  }
  const res = await fetch(`${config.openaiBaseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.openaiApiKey}`,
    },
    body: JSON.stringify({
      model: config.openaiModel,
      messages: [
        { role: "system", content: config.systemPrompt },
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

async function callClaudeApi(config: MultiWatcherConfig, prompt: string): Promise<string> {
  if (!config.anthropicApiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set in .env");
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.anthropicApiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: config.claudeModel,
      max_tokens: 512,
      system: config.systemPrompt,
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

function notifyDesktopAndClipboard(title: string, promptText: string, openWebApp: "none" | "chatgpt" | "claude"): void {
  if (process.platform === "win32") {
    // Copy prompt to clipboard via PowerShell
    const encoded = Buffer.from(promptText, "utf16le").toString("base64");
    execFile(
      "powershell",
      ["-NoProfile", "-Command", `$txt = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encoded}')); Set-Clipboard -Value $txt`],
      { windowsHide: true },
      () => {}
    );

    // Show Windows balloon notification
    const safeTitle = title.replace(/'/g, "''");
    const psNotify = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "$n = New-Object System.Windows.Forms.NotifyIcon",
      "$n.Icon = [System.Drawing.SystemIcons]::Information",
      "$n.Visible = $true",
      `$n.ShowBalloonTip(6000, '${safeTitle}', 'Da copy prompt vao Clipboard. Dan (Ctrl+V) vao ChatGPT / Claude!', [System.Windows.Forms.ToolTipIcon]::Info)`,
      "Start-Sleep -Seconds 7",
      "$n.Dispose()",
    ].join("; ");
    execFile("powershell", ["-NoProfile", "-Command", psNotify], { windowsHide: true }, () => {});

    if (openWebApp === "chatgpt") {
      execFile("cmd", ["/c", "start", "", "https://chatgpt.com"], { windowsHide: true }, () => {});
    } else if (openWebApp === "claude") {
      execFile("cmd", ["/c", "start", "", "https://claude.ai"], { windowsHide: true }, () => {});
    }
  } else if (process.platform === "darwin") {
    const child = execFile("pbcopy", () => {});
    child.stdin?.end(promptText);
    const safeTitle = title.replace(/"/g, '\\"');
    execFile("osascript", ["-e", `display notification "Da copy prompt vao Clipboard" with title "${safeTitle}"`], () => {});
    if (openWebApp === "chatgpt") execFile("open", ["https://chatgpt.com"], () => {});
    else if (openWebApp === "claude") execFile("open", ["https://claude.ai"], () => {});
  } else {
    const safeTitle = title.replace(/"/g, '\\"');
    execFile("notify-send", [safeTitle, "Da copy prompt vao Clipboard (hoac xem console)"], () => {});
    if (openWebApp === "chatgpt") execFile("xdg-open", ["https://chatgpt.com"], () => {});
    else if (openWebApp === "claude") execFile("xdg-open", ["https://claude.ai"], () => {});
  }
}

async function handleBatch(config: MultiWatcherConfig, fresh: StoredMessage[]): Promise<void> {
  const { title, promptText } = buildAntigravityPrompt(fresh, config.autoReply);

  for (const target of config.targets) {
    if (target === "antigravity") {
      const agyCfg = readConfigFromEnv();
      if (!agyCfg.lsAddress || !agyCfg.csrfToken) {
        console.warn("[Watcher:antigravity] Skipped: missing ANTIGRAVITY_LS_ADDRESS / ANTIGRAVITY_CSRF_TOKEN");
        continue;
      }
      const convId = await createAntigravityConversation(agyCfg, title, promptText);
      console.log(`[Watcher:antigravity] Woke Antigravity conversation: ${convId}`);
    } else if (target === "chatgpt-api" || target === "claude-api") {
      const reply =
        target === "chatgpt-api"
          ? await callChatGPTApi(config, promptText)
          : await callClaudeApi(config, promptText);

      if (!reply) continue;
      const last = fresh[fresh.length - 1];
      if (config.autoReply) {
        await daemonFetch(config, "/api/messages/send", {
          method: "POST",
          body: JSON.stringify({
            threadId: last.threadId,
            threadType: last.threadType,
            message: reply,
          }),
        });
        console.log(`[Watcher:${target}] Auto-replied to ${last.senderName} (${last.threadId}): ${reply}`);
      } else {
        console.log(`[Watcher:${target}] Draft for ${last.senderName} (${last.threadId}):\n${reply}\n`);
      }
    } else if (target === "desktop-notify") {
      notifyDesktopAndClipboard(title, promptText, config.openWebApp);
      console.log(`[Watcher:desktop-notify] Notified & copied prompt to Clipboard (${title})`);
    }
  }
}

async function main() {
  loadDotEnvIfPresent();
  const config = readMultiConfig();

  if (config.targets.includes("chatgpt-api") && !config.openaiApiKey) {
    console.error("[Multi Watcher] Missing OPENAI_API_KEY in .env (required for WATCH_TARGETS=chatgpt-api).");
    process.exit(1);
  }
  if (config.targets.includes("claude-api") && !config.anthropicApiKey) {
    console.error("[Multi Watcher] Missing ANTHROPIC_API_KEY in .env (required for WATCH_TARGETS=claude-api).");
    process.exit(1);
  }

  console.log(
    `[Multi Watcher] Listening at ${config.daemonUrl} | targets=${config.targets.join(",")} | poll=${config.pollIntervalMs}ms | autoReply=${config.autoReply}`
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

      await handleBatch(config, fresh);
    } catch (err) {
      console.error("[Multi Watcher] Error:", err instanceof Error ? err.message : String(err));
    } finally {
      busy = false;
    }
  };

  await tick();
  setInterval(tick, config.pollIntervalMs);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]).endsWith("multi-watcher.js");
if (isDirectRun) {
  main().catch((err) => {
    console.error("[Multi Watcher] Fatal:", err);
    process.exit(1);
  });
}
