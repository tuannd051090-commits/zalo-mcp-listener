---
name: zalo-auto-reply
description: >-
  Event-driven Zalo message listener and auto-reply workflow using the `zalo`
  MCP server and local daemon (`http://127.0.0.1:3456`). Use when the user asks
  to manage Zalo, listen for incoming Zalo messages, or auto-reply on Zalo
  without burning AI tokens while idle.
---

# Zalo Event-Driven Auto-Reply Workflow

When the user asks to receive and reply to Zalo messages in the current conversation without wasting AI tokens on periodic polling:

## 1. Verify Zalo Connection
- Call `zalo_get_status` (MCP server `zalo`) to confirm `"state": "connected"` and `"listenerRunning": true`.
- Check for any existing unread messages with `zalo_get_messages` (`{"unreadOnly": true, "limit": 20}`).

## 2. Reply & Mark Read
For each unread incoming message (`isSelf === false`):
- Mark it as read via `zalo_mark_read` (`{"messageIds": ["<id>"]}`) **before** starting the next waiter so the waiter does not re-trigger on the same message.
- Send a polite, natural reply via `zalo_send_message` (`threadId`, `threadType`, `message`).

## 3. Event-Driven Local Waiter (Zero-Token Idle)
Instead of `schedule` timers (which consume AI turns/tokens even when idle), run a lightweight background PowerShell loop via `run_command` (`WaitMsBeforeAsync: 500`) that polls the local daemon every 3 seconds and only exits when `count > 0`:

```powershell
while ($true) { try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:3456/api/messages?unreadOnly=true&limit=20" -TimeoutSec 5; if ($r.count -gt 0) { $r | ConvertTo-Json -Depth 6; break } } catch {} Start-Sleep -Seconds 3 }
```

- End the turn after launching the background task; the system will automatically wake the agent when a new message arrives.
- On wakeup: mark read -> reply -> re-launch the waiter.

## Notes
- Configure the `zalo` MCP server in `~/.gemini/config/mcp_config.json` (or `~/.gemini/antigravity/mcp_config.json`) pointing to `<PATH_TO_REPO>/dist/mcp-stdio.js`.
- If `npm install` ever fails with `Cannot read properties of null (reading 'edgesOut')`, delete `package-lock.json` and `node_modules` and run `npm install --legacy-peer-deps`.
