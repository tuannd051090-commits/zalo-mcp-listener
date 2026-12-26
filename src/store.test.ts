import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, afterEach } from "vitest";
import { LocalStore } from "./store.js";
import type { StoredMessage } from "./types.js";

function makeMsg(overrides: Partial<StoredMessage> = {}): StoredMessage {
  return {
    id: `t1_${Math.random()}`,
    msgId: String(Math.floor(Math.random() * 100000)),
    cliMsgId: "1",
    threadId: "thread-1",
    threadType: "user",
    senderId: "user-1",
    senderName: "Nguyen Van A",
    content: "Xin chao",
    rawContent: "Xin chao",
    msgType: "webchat",
    timestamp: Date.now(),
    isSelf: false,
    read: false,
    ...overrides,
  };
}

describe("LocalStore", () => {
  const dirs: string[] = [];

  function createTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zalo-mcp-test-"));
    dirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("persists and loads Zalo session credentials", () => {
    const dir = createTempDir();
    const store = new LocalStore(dir);
    expect(store.loadSession()).toBeNull();

    store.saveSession({
      imei: "test-imei",
      userAgent: "test-ua",
      cookie: [],
    });

    const store2 = new LocalStore(dir);
    expect(store2.loadSession()).toEqual({
      imei: "test-imei",
      userAgent: "test-ua",
      cookie: [],
    });

    store2.clearSession();
    expect(store2.loadSession()).toBeNull();
  });

  it("deduplicates, filters, and marks messages read", () => {
    const dir = createTempDir();
    const store = new LocalStore(dir, 20);

    const m1 = makeMsg({ msgId: "101", timestamp: 1000, threadId: "u1", content: "Hi" });
    const m2 = makeMsg({ msgId: "102", timestamp: 2000, threadId: "g1", threadType: "group", content: "Group hi" });
    const m3 = makeMsg({ msgId: "103", timestamp: 3000, threadId: "u1", isSelf: true, read: true, content: "Reply" });

    expect(store.addMessage(m1)).toBe(true);
    expect(store.addMessage(m1)).toBe(false); // duplicate
    expect(store.addMessage(m2)).toBe(true);
    expect(store.addMessage(m3)).toBe(true);

    expect(store.getUnreadCount()).toBe(2);
    expect(store.getMessages({ threadId: "u1" })).toHaveLength(2);
    expect(store.getMessages({ unreadOnly: true })).toHaveLength(2);
    expect(store.getMessages({ threadType: "group" })).toHaveLength(1);

    const updated = store.markRead({ threadId: "u1" });
    expect(updated).toBe(1);
    expect(store.getUnreadCount()).toBe(1);
  });
});
