import { describe, expect, it } from "vitest";
import { parseTargets } from "./multi-watcher.js";

describe("multi-watcher", () => {
  it("parses valid watch targets and falls back to desktop-notify", () => {
    expect(parseTargets("antigravity, chatgpt-api, claude-api")).toEqual([
      "antigravity",
      "chatgpt-api",
      "claude-api",
    ]);
    expect(parseTargets("invalid-target")).toEqual(["desktop-notify"]);
    expect(parseTargets(undefined)).toEqual(["desktop-notify"]);
  });
});
