# Zalo Personal Listener + MCP Server

Cầu nối tài khoản **Zalo cá nhân** với các **AI Desktop App** hỗ trợ MCP và các **LLM/REST API**.

- Đăng nhập bằng **QR Code** qua Web UI (`http://127.0.0.1:3456`), tự động mở trình duyệt khi chưa có phiên đăng nhập, tự lưu session (`data/session.json`).
- Lắng nghe tin nhắn cá nhân & nhóm theo thời gian thực (`zca-js`), lưu lịch sử cục bộ (`data/messages.json`).

---

## 1. Cài đặt & Chạy Daemon

```bash
npm install
npm run build
npm run start
```

Hoặc chạy **1 lệnh tự động** (tự tạo `ZALO_API_TOKEN` trong `.env`, chạy daemon, mở `cloudflared` HTTPS tunnel và copy sẵn MCP URL vào Clipboard cho **Meta Muse / ChatGPT**):

```powershell
npm run start:tunnel
```

Khi chạy `npm run start`, nếu chưa đăng nhập, trình duyệt sẽ tự động mở `http://127.0.0.1:3456` để bạn quét mã QR.

---

## 2. Cầu nối với các AI Desktop App (MCP)

### Nhóm 1: Antigravity, Claude Desktop, Cursor, Windsurf (`stdio` MCP)

Dùng chung cấu hình `mcpServers`:

```json
{
  "mcpServers": {
    "zalo": {
      "command": "node",
      "args": ["C:/Users/ADMIN/.gemini/antigravity/scratch/zalo-mcp-listener/dist/mcp-stdio.js"],
      "env": {
        "ZALO_DAEMON_URL": "http://127.0.0.1:3456"
      }
    }
  }
}
```

Đặt vào file cấu hình của từng app:
- **Antigravity**: `~/.gemini/antigravity/mcp_config.json`
- **Claude Desktop (Windows)**: `%APPDATA%\Claude\claude_desktop_config.json`
- **Cursor**: `~/.cursor/mcp.json`
- **Windsurf**: `~/.codeium/windsurf/mcp_config.json`

### Nhóm 2: VS Code (GitHub Copilot MCP)

Tạo `.vscode/mcp.json` trong workspace:

```json
{
  "servers": {
    "zalo": {
      "type": "stdio",
      "command": "node",
      "args": ["C:/Users/ADMIN/.gemini/antigravity/scratch/zalo-mcp-listener/dist/mcp-stdio.js"],
      "env": {
        "ZALO_DAEMON_URL": "http://127.0.0.1:3456"
      }
    }
  }
}
```

### Nhóm 3: ChatGPT (Web / Desktop / Codex CLI)

- **ChatGPT Web & Desktop (gói Plus/Pro/Team/Enterprise/Edu)**:
  1. Đặt `ZALO_API_TOKEN` trong `.env` rồi khởi động lại `npm run start`.
  2. Mở HTTPS tunnel tới cổng `3456` (ví dụ `cloudflared tunnel --url http://127.0.0.1:3456` hoặc dùng VPS có domain HTTPS).
  3. Vào **Settings → Connectors → Developer Mode** trên ChatGPT và thêm MCP URL:
     `https://<domain-hoac-tunnel>/mcp`
- **OpenAI Codex CLI (`~/.codex/config.toml`)**:
  ```toml
  [mcp_servers.zalo]
  command = "node"
  args = ["C:/Users/ADMIN/.gemini/antigravity/scratch/zalo-mcp-listener/dist/mcp-stdio.js"]
  ```

### Nhóm 4: Meta Muse (Muse App & Muse Code)

- **Muse App (Settings → Connectors → Add Custom Connector)**:
  1. Đặt `ZALO_API_TOKEN` trong `.env` rồi khởi động lại `npm run start`.
  2. Mở HTTPS tunnel tới cổng `3456` (`cloudflared tunnel --url http://127.0.0.1:3456` hoặc dùng VPS có domain HTTPS).
  3. Nhập **MCP Server URL**: `https://<domain-hoac-tunnel>/mcp` kèm Bearer Token `ZALO_API_TOKEN`.
- **Muse Code (Terminal Agent)**:
  ```json
  "mcp_servers": {
    "zalo": {
      "command": "node",
      "args": ["C:/Users/ADMIN/.gemini/antigravity/scratch/zalo-mcp-listener/dist/mcp-stdio.js"],
      "env": {
        "ZALO_DAEMON_URL": "http://127.0.0.1:3456"
      }
    }
  }
  ```

### Nhóm 5: Cherry Studio / MCP Client hỗ trợ Streamable HTTP

- **Streamable HTTP URL**: `http://127.0.0.1:3456/mcp` (hoặc dùng `stdio` như trên).

---

## 3. Cầu nối qua API (Dành riêng cho tích hợp API & Automation)

### A. REST API & OpenAPI 3.1 (ChatGPT Custom GPT, n8n, Make, Webhook/Script)

- **OpenAPI 3.1 Schema**: `GET http://127.0.0.1:3456/openapi.json`
- **Endpoints chính**:
  - `GET /api/status` — Trạng thái đăng nhập & listener
  - `GET /api/messages?unreadOnly=true&limit=50` — Lấy tin nhắn mới/chưa đọc
  - `POST /api/messages/send` — Gửi tin nhắn (`{ "threadId", "message", "threadType": "user" | "group" }`)
  - `POST /api/messages/read` — Đánh dấu đã đọc
  - `GET /api/friends?query=...` — Tìm bạn bè
  - `GET /api/groups?query=...` — Tìm nhóm chat
  - `GET /api/users/find?phone=...` — Tìm user theo số điện thoại
- **Bảo mật khi public qua tunnel**: Đặt `ZALO_API_TOKEN` trong `.env`, mọi request tới `/api/*` và `/mcp` sẽ yêu cầu header `Authorization: Bearer <ZALO_API_TOKEN>`.

### B. AI Bridge Worker (`npm run ai-bridge`) cho LLM API

Chạy worker nền kết nối trực tiếp với **Gemini API**, **OpenAI API**, hoặc **Claude API**:

```powershell
# Google Gemini API
$env:AI_PROVIDER="gemini"; $env:GEMINI_API_KEY="..."; $env:AI_AUTO_REPLY="false"; npm run ai-bridge

# OpenAI / ChatGPT API (hoặc Ollama/LM Studio qua OPENAI_BASE_URL)
$env:AI_PROVIDER="openai"; $env:OPENAI_API_KEY="..."; $env:AI_AUTO_REPLY="false"; npm run ai-bridge

# Anthropic Claude API
$env:AI_PROVIDER="claude"; $env:ANTHROPIC_API_KEY="..."; $env:AI_AUTO_REPLY="false"; npm run ai-bridge
```

---

## 4. Các MCP Tools có sẵn

| Tool | Chức năng |
| --- | --- |
| `zalo_get_status` | Kiểm tra trạng thái đăng nhập, số tin chưa đọc, link QR |
| `zalo_start_qr_login` | Bắt đầu phiên đăng nhập QR mới |
| `zalo_get_messages` | Đọc tin nhắn mới/chưa đọc hoặc lọc theo `threadId`, `threadType`, thời gian |
| `zalo_mark_read` | Đánh dấu đã đọc trong bộ nhớ listener |
| `zalo_send_message` | Gửi tin nhắn tới người dùng hoặc nhóm |
| `zalo_list_friends` | Liệt kê / tìm kiếm danh bạ bạn bè |
| `zalo_list_groups` | Liệt kê / tìm kiếm nhóm chat đã tham gia |
| `zalo_find_user` | Tìm tài khoản Zalo theo số điện thoại |
