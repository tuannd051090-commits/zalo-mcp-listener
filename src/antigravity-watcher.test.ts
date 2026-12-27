import { describe, expect, it } from "vitest";
import { buildAntigravityPrompt, filterIncomingMessages } from "./antigravity-watcher.js";
import type { StoredMessage } from "./types.js";

function makeMsg(overrides: Partial<StoredMessage> = {}): StoredMessage {
  return {
    id: "u1_100",
    msgId: "100",
    cliMsgId: "100",
    threadId: "u1",
    threadType: "user",
    senderId: "u1",
    senderName: "Minh",
    content: "Chiều nay họp mấy giờ?",
    rawContent: "Chiều nay họp mấy giờ?",
    msgType: "webchat",
    timestamp: 1735200000000,
    isSelf: false,
    read: false,
    ...overrides,
  };
}

describe("antigravity-watcher", () => {
  it("filters out processed, self, disallowed groups, and non-whitelisted threads", () => {
    const processed = new Set(["u1_100"]);
    const msgs = [
      makeMsg({ id: "u1_100" }), // already processed
      makeMsg({ id: "u1_101", isSelf: true }), // self
      makeMsg({ id: "g1_102", threadId: "g1", threadType: "group" }), // group
      makeMsg({ id: "u2_103", threadId: "u2", senderName: "Lan" }), // allowed user
    ];

    const filtered = filterIncomingMessages(msgs, processed, {
      allowGroups: false,
      allowedThreads: new Set(["u2"]),
    });

    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe("u2_103");
  });

  it("builds title and prompt for draft vs autoReply modes", () => {
    const msgs = [makeMsg({ id: "u1_200", senderName: "Tuấn" })];

    const draft = buildAntigravityPrompt(msgs, false);
    expect(draft.title).toBe("Zalo: Tuấn");
    expect(draft.promptText).toContain("KHÔNG tự ý gọi `zalo_send_message`");

    const auto = buildAntigravityPrompt(msgs, true);
    expect(auto.promptText).toContain("zalo_send_message");
    expect(auto.promptText).toContain("zalo_mark_read");
  });
});
