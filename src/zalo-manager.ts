import EventEmitter from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import {
  Zalo,
  ThreadType,
  LoginQRCallbackEventType,
  type API,
  type Message,
  type LoginQRCallbackEvent,
} from "zca-js";
import { LocalStore } from "./store.js";
import type {
  AccountSummary,
  FriendSummary,
  GroupSummary,
  LoginState,
  StoredMessage,
  ThreadKind,
  ZaloStatus,
} from "./types.js";

function formatContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (content && typeof content === "object") {
    const obj = content as Record<string, unknown>;
    if (typeof obj.title === "string" && obj.title) {
      const desc = typeof obj.description === "string" && obj.description ? ` - ${obj.description}` : "";
      const href = typeof obj.href === "string" && obj.href ? ` (${obj.href})` : "";
      return `[Attachment: ${obj.title}${desc}${href}]`;
    }
    try {
      return JSON.stringify(content);
    } catch {
      return "[Non-text content]";
    }
  }
  return String(content ?? "");
}

export class ZaloManager extends EventEmitter {
  private readonly store: LocalStore;
  private readonly daemonUrl: string;
  private api: API | null = null;
  private state: LoginState = "idle";
  private listenerRunning = false;
  private account: AccountSummary | null = null;
  private qrImageDataUrl: string | null = null;
  private scannedProfile: { displayName: string; avatar: string } | null = null;
  private lastError: string | null = null;
  private qrAbortFn: (() => unknown) | null = null;
  private loginPromise: Promise<void> | null = null;

  constructor(store: LocalStore, daemonUrl: string) {
    super();
    this.store = store;
    this.daemonUrl = daemonUrl;
  }

  getStatus(): ZaloStatus {
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const mcpStdioPath = path.join(rootDir, "dist", "mcp-stdio.js").replace(/\\/g, "/");
    return {
      state: this.state,
      listenerRunning: this.listenerRunning,
      account: this.account,
      qrImageDataUrl: this.qrImageDataUrl,
      scannedProfile: this.scannedProfile,
      lastError: this.lastError,
      unreadCount: this.store.getUnreadCount(),
      totalStoredMessages: this.store.getTotalCount(),
      daemonUrl: this.daemonUrl,
      mcpStdioPath,
    };
  }

  private emitStatus(): void {
    this.emit("status", this.getStatus());
  }

  async tryAutoLogin(): Promise<boolean> {
    const saved = this.store.loadSession();
    if (!saved) {
      return false;
    }

    this.state = "logging_in";
    this.lastError = null;
    this.emitStatus();

    try {
      const zalo = new Zalo({ selfListen: true, logging: false });
      const api = await zalo.login(saved);
      await this.onLoggedIn(api);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.lastError = `Auto-login failed (session may have expired): ${message}`;
      this.state = "idle";
      this.api = null;
      this.emitStatus();
      return false;
    }
  }

  async startQRLogin(): Promise<ZaloStatus> {
    if (this.state === "connected" && this.api) {
      return this.getStatus();
    }

    if (this.loginPromise && (this.state === "qr_ready" || this.state === "qr_scanned" || this.state === "logging_in")) {
      return this.getStatus();
    }

    this.cancelQRLogin();
    this.state = "logging_in";
    this.qrImageDataUrl = null;
    this.scannedProfile = null;
    this.lastError = null;
    this.emitStatus();

    const zalo = new Zalo({ selfListen: true, logging: false });

    this.loginPromise = (async () => {
      try {
        const api = await zalo.loginQR({}, async (event: LoginQRCallbackEvent) => {
          switch (event.type) {
            case LoginQRCallbackEventType.QRCodeGenerated: {
              this.qrAbortFn = event.actions.abort;
              const rawImg = event.data.image;
              if (rawImg) {
                this.qrImageDataUrl = rawImg.startsWith("data:image")
                  ? rawImg
                  : `data:image/png;base64,${rawImg}`;
              } else if (event.data.code) {
                this.qrImageDataUrl = await QRCode.toDataURL(event.data.code);
              }
              this.state = "qr_ready";
              this.scannedProfile = null;
              this.emitStatus();
              break;
            }
            case LoginQRCallbackEventType.QRCodeScanned: {
              this.qrAbortFn = event.actions.abort;
              this.state = "qr_scanned";
              this.scannedProfile = {
                displayName: event.data.display_name,
                avatar: event.data.avatar,
              };
              this.emitStatus();
              break;
            }
            case LoginQRCallbackEventType.QRCodeExpired: {
              this.state = "qr_expired";
              this.qrImageDataUrl = null;
              this.emitStatus();
              break;
            }
            case LoginQRCallbackEventType.QRCodeDeclined: {
              this.state = "qr_declined";
              this.qrImageDataUrl = null;
              this.lastError = "QR login was declined on phone.";
              this.emitStatus();
              break;
            }
            case LoginQRCallbackEventType.GotLoginInfo: {
              this.store.saveSession({
                cookie: event.data.cookie,
                imei: event.data.imei,
                userAgent: event.data.userAgent,
              });
              break;
            }
          }
        });

        await this.onLoggedIn(api);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (this.state !== "qr_declined" && this.state !== "qr_expired") {
          this.state = "error";
          this.lastError = message;
          this.emitStatus();
        }
      } finally {
        this.qrAbortFn = null;
        this.loginPromise = null;
      }
    })();

    // Wait briefly so QRCodeGenerated has a chance to fire before returning HTTP response
    await new Promise((resolve) => setTimeout(resolve, 400));
    return this.getStatus();
  }

  cancelQRLogin(): void {
    if (this.qrAbortFn) {
      try {
        this.qrAbortFn();
      } catch {
        // ignore abort error
      }
      this.qrAbortFn = null;
    }
    if (this.state === "qr_ready" || this.state === "qr_scanned") {
      this.state = "idle";
      this.qrImageDataUrl = null;
      this.scannedProfile = null;
      this.emitStatus();
    }
  }

  async logout(clearSavedSession = true): Promise<void> {
    this.cancelQRLogin();
    if (this.api) {
      try {
        this.api.listener.stop();
      } catch {
        // ignore
      }
      if (clearSavedSession) {
        try {
          await this.api.logout();
        } catch {
          // ignore
        }
      }
    }
    if (clearSavedSession) {
      this.store.clearSession();
    }
    this.api = null;
    this.account = null;
    this.listenerRunning = false;
    this.qrImageDataUrl = null;
    this.scannedProfile = null;
    this.state = "idle";
    this.emitStatus();
  }

  private async onLoggedIn(api: API): Promise<void> {
    this.api = api;
    this.qrImageDataUrl = null;
    this.scannedProfile = null;
    this.lastError = null;

    let uid = "";
    let name = "Zalo User";
    let avatar: string | undefined;

    try {
      uid = api.getOwnId();
    } catch {
      // ignore
    }

    try {
      const info = (await api.fetchAccountInfo()) as Record<string, unknown> | undefined;
      const profile = (info?.profile as Record<string, unknown> | undefined) ?? info;
      if (profile) {
        if (typeof profile.displayName === "string") name = profile.displayName;
        else if (typeof profile.zaloName === "string") name = profile.zaloName;
        if (typeof profile.avatar === "string") avatar = profile.avatar;
        if (!uid && typeof profile.userId === "string") uid = profile.userId;
      }
    } catch {
      // ignore
    }

    this.account = { uid, name, avatar };
    this.state = "connected";
    this.attachListener(api);
    this.emitStatus();
  }

  private attachListener(api: API): void {
    const listener = api.listener;

    listener.on("connected", () => {
      this.listenerRunning = true;
      this.state = "connected";
      this.emitStatus();
    });

    listener.on("closed", (code, reason) => {
      this.listenerRunning = false;
      this.lastError = `Listener closed (${code}): ${reason}`;
      this.emitStatus();
    });

    listener.on("error", (err) => {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.emitStatus();
    });

    listener.on("message", (msg: Message) => {
      const threadType: ThreadKind = msg.type === ThreadType.Group ? "group" : "user";
      const tsNum = Number(msg.data.ts) || Date.now();
      const stored: StoredMessage = {
        id: `${msg.threadId}_${msg.data.msgId || msg.data.cliMsgId || tsNum}`,
        msgId: String(msg.data.msgId ?? ""),
        cliMsgId: String(msg.data.cliMsgId ?? ""),
        threadId: String(msg.threadId),
        threadType,
        senderId: String(msg.data.uidFrom ?? msg.threadId),
        senderName: String(msg.data.dName || msg.data.uidFrom || "Unknown"),
        content: formatContent(msg.data.content),
        rawContent: msg.data.content,
        msgType: String(msg.data.msgType ?? "text"),
        timestamp: tsNum,
        isSelf: Boolean(msg.isSelf),
        read: Boolean(msg.isSelf),
      };

      const added = this.store.addMessage(stored);
      if (added) {
        this.emit("message", stored);
        this.emitStatus();
      }
    });

    listener.start({ retryOnClose: true });
    this.listenerRunning = true;
  }

  private requireApi(): API {
    if (!this.api || this.state !== "connected") {
      throw new Error(
        `Zalo is not connected (state: ${this.state}). Please open ${this.daemonUrl} to scan the QR code and log in.`
      );
    }
    return this.api;
  }

  async sendMessage(params: {
    threadId: string;
    message: string;
    threadType?: ThreadKind;
    urgency?: 0 | 1 | 2;
  }): Promise<{ msgId: number | null; threadId: string; threadType: ThreadKind }> {
    const api = this.requireApi();
    const threadType: ThreadKind = params.threadType ?? "user";
    const zcaThreadType = threadType === "group" ? ThreadType.Group : ThreadType.User;

    const payload =
      params.urgency !== undefined
        ? { msg: params.message, urgency: params.urgency }
        : params.message;

    const res = await api.sendMessage(payload, params.threadId, zcaThreadType);
    const msgId = res?.message?.msgId ?? null;

    // Also record outgoing message in store so AI has full context
    const now = Date.now();
    const stored: StoredMessage = {
      id: `${params.threadId}_${msgId ?? now}`,
      msgId: String(msgId ?? now),
      cliMsgId: String(now),
      threadId: params.threadId,
      threadType,
      senderId: this.account?.uid ?? "self",
      senderName: this.account?.name ?? "Me",
      content: params.message,
      rawContent: params.message,
      msgType: "webchat",
      timestamp: now,
      isSelf: true,
      read: true,
    };
    if (this.store.addMessage(stored)) {
      this.emit("message", stored);
      this.emitStatus();
    }

    return { msgId, threadId: params.threadId, threadType };
  }

  async listFriends(query?: string, limit = 50): Promise<FriendSummary[]> {
    const api = this.requireApi();
    const friends = await api.getAllFriends(200, 1);
    const q = query?.trim().toLowerCase();

    const mapped: FriendSummary[] = friends.map((f) => ({
      userId: f.userId,
      displayName: f.displayName || f.zaloName || f.username || f.userId,
      zaloName: f.zaloName || f.displayName || "",
      avatar: f.avatar,
      phoneNumber: f.phoneNumber,
    }));

    const filtered = q
      ? mapped.filter(
          (f) =>
            f.displayName.toLowerCase().includes(q) ||
            f.zaloName.toLowerCase().includes(q) ||
            (f.phoneNumber && f.phoneNumber.includes(q)) ||
            f.userId.includes(q)
        )
      : mapped;

    return filtered.slice(0, Math.max(1, Math.min(limit, 200)));
  }

  async listGroups(query?: string, limit = 50): Promise<GroupSummary[]> {
    const api = this.requireApi();
    const res = await api.getAllGroups();
    const groupIds = Object.keys(res.gridVerMap ?? {});
    if (groupIds.length === 0) return [];

    // Fetch group details in batches of 20
    const summaries: GroupSummary[] = [];
    for (let i = 0; i < groupIds.length; i += 20) {
      const batch = groupIds.slice(i, i + 20);
      try {
        const info = await api.getGroupInfo(batch);
        const gridInfoMap = (info as { gridInfoMap?: Record<string, { name?: string; totalMember?: number; avt?: string }> }).gridInfoMap ?? {};
        for (const gid of batch) {
          const g = gridInfoMap[gid];
          summaries.push({
            groupId: gid,
            name: g?.name || `Group ${gid}`,
            totalMember: g?.totalMember,
            avatar: g?.avt,
          });
        }
      } catch {
        for (const gid of batch) {
          summaries.push({ groupId: gid, name: `Group ${gid}` });
        }
      }
    }

    const q = query?.trim().toLowerCase();
    const filtered = q
      ? summaries.filter((g) => g.name.toLowerCase().includes(q) || g.groupId.includes(q))
      : summaries;

    return filtered.slice(0, Math.max(1, Math.min(limit, 200)));
  }

  async findUserByPhone(phoneNumber: string): Promise<Record<string, unknown>> {
    const api = this.requireApi();
    const user = await api.findUser(phoneNumber);
    return (user as unknown as Record<string, unknown>) ?? {};
  }
}
