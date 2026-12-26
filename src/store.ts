import fs from "node:fs";
import path from "node:path";
import type { PersistedSession, StoredMessage, ThreadKind } from "./types.js";

export interface MessageFilter {
  threadId?: string;
  threadType?: ThreadKind;
  unreadOnly?: boolean;
  includeSelf?: boolean;
  sinceTimestamp?: number;
  limit?: number;
}

export class LocalStore {
  private readonly dataDir: string;
  private readonly sessionFile: string;
  private readonly messagesFile: string;
  private readonly maxMessages: number;
  private messages: StoredMessage[] = [];

  constructor(dataDir: string, maxMessages = 500) {
    this.dataDir = path.resolve(dataDir);
    this.sessionFile = path.join(this.dataDir, "session.json");
    this.messagesFile = path.join(this.dataDir, "messages.json");
    this.maxMessages = Math.max(10, maxMessages);

    fs.mkdirSync(this.dataDir, { recursive: true });
    this.loadMessages();
  }

  loadSession(): PersistedSession | null {
    try {
      if (!fs.existsSync(this.sessionFile)) return null;
      const raw = fs.readFileSync(this.sessionFile, "utf-8");
      const parsed = JSON.parse(raw) as PersistedSession;
      if (!parsed || !parsed.imei || !parsed.cookie || !parsed.userAgent) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  saveSession(session: PersistedSession): void {
    fs.writeFileSync(this.sessionFile, JSON.stringify(session, null, 2), "utf-8");
  }

  clearSession(): void {
    if (fs.existsSync(this.sessionFile)) {
      fs.unlinkSync(this.sessionFile);
    }
  }

  private loadMessages(): void {
    try {
      if (!fs.existsSync(this.messagesFile)) {
        this.messages = [];
        return;
      }
      const raw = fs.readFileSync(this.messagesFile, "utf-8");
      const parsed = JSON.parse(raw);
      this.messages = Array.isArray(parsed) ? parsed : [];
    } catch {
      this.messages = [];
    }
  }

  private persistMessages(): void {
    fs.writeFileSync(this.messagesFile, JSON.stringify(this.messages, null, 2), "utf-8");
  }

  addMessage(msg: StoredMessage): boolean {
    const exists = this.messages.some(
      (m) => m.msgId === msg.msgId && m.threadId === msg.threadId && m.timestamp === msg.timestamp
    );
    if (exists) return false;

    this.messages.push(msg);
    if (this.messages.length > this.maxMessages) {
      this.messages = this.messages.slice(this.messages.length - this.maxMessages);
    }
    this.persistMessages();
    return true;
  }

  getMessages(filter: MessageFilter = {}): StoredMessage[] {
    const {
      threadId,
      threadType,
      unreadOnly = false,
      includeSelf = true,
      sinceTimestamp,
      limit = 50,
    } = filter;

    let result = this.messages;

    if (threadId) {
      result = result.filter((m) => m.threadId === threadId);
    }
    if (threadType) {
      result = result.filter((m) => m.threadType === threadType);
    }
    if (unreadOnly) {
      result = result.filter((m) => !m.read && !m.isSelf);
    }
    if (!includeSelf) {
      result = result.filter((m) => !m.isSelf);
    }
    if (sinceTimestamp !== undefined) {
      result = result.filter((m) => m.timestamp >= sinceTimestamp);
    }

    const safeLimit = Math.max(1, Math.min(limit, 500));
    return result.slice(-safeLimit);
  }

  markRead(options: { threadId?: string; messageIds?: string[] } = {}): number {
    let updated = 0;
    const idSet = options.messageIds ? new Set(options.messageIds) : null;

    for (const msg of this.messages) {
      if (msg.read) continue;
      if (options.threadId && msg.threadId !== options.threadId) continue;
      if (idSet && !idSet.has(msg.id) && !idSet.has(msg.msgId)) continue;
      msg.read = true;
      updated++;
    }

    if (updated > 0) {
      this.persistMessages();
    }
    return updated;
  }

  getUnreadCount(): number {
    return this.messages.filter((m) => !m.read && !m.isSelf).length;
  }

  getTotalCount(): number {
    return this.messages.length;
  }
}
