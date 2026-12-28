# Zalo Personal Listener + MCP Server

Cầu nối tài khoản **Zalo cá nhân** với các **AI Desktop / Web Apps** hỗ trợ MCP (**Antigravity, Claude Desktop, ChatGPT, Meta Muse, Cursor, Windsurf, VS Code, Cherry Studio**) và các **REST / LLM API**.

- Đăng nhập bằng **QR Code** qua Web UI (`http://127.0.0.1:3456`), tự động mở trình duyệt khi chưa có phiên đăng nhập, tự lưu session (`data/session.json`).
- Lắng nghe tin nhắn cá nhân & nhóm theo thời gian thực (`zca-js`), lưu lịch sử cục bộ (`data/messages.json`).

---

## 1. Kích hoạt & Chạy nhanh (từng bước)

### Bước 1: Clone & Cài đặt (ai cũng chạy được trên Windows / macOS / Linux)
```bash
git clone https://github.com/ntuan25175-source/zalo-mcp-listener.git
cd zalo-mcp-listener
```
- **Trên Windows:** bấm đúp file `0-Cai-Dat-Lan-Dau.bat` (tự kiểm tra Node.js, tạo `.env` + `ZALO_API_TOKEN`, chạy `npm install` — tự fallback `--legacy-peer-deps` nếu gặp lỗi `edgesOut` — và `npm run build`).
- **Trên macOS / Linux:** chạy `npm install && npm run build` (nếu gặp lỗi `edgesOut`, xóa `package-lock.json` & `node_modules` rồi chạy `npm install --legacy-peer-deps`).

### Bước 2: Khởi chạy Zalo Listener Daemon
**Cách đơn giản nhất (Windows):** Bấm đúp trực tiếp vào file `.bat` trong thư mục dự án (tự cài `node_modules` & tự build nếu là lần đầu):
- `1-Chay-Zalo-Listener.bat`: Chạy Zalo Listener nội bộ (dùng cho **Antigravity, Claude Desktop, Cursor, Windsurf, VS Code**).
- `2-Chay-Zalo-Tunnel-Muse-ChatGPT.bat`: Chạy Zalo Listener + Cloudflare HTTPS Tunnel (dùng cho **Meta Muse App, ChatGPT**).
- `3-Bat-Antigravity-Watcher.bat`: Chạy event-driven watcher đánh thức Antigravity khi có tin Zalo mới.
- `4-Bat-Watcher-ChatGPT-Claude.bat`: Chạy event-driven watcher đa mục tiêu cho **ChatGPT, Claude, Antigravity** (hoặc thông báo Windows + copy prompt sẵn vào Clipboard).

Hoặc chạy bằng dòng lệnh:
Chọn **1 trong 2** cách:

- **Cách A — Dùng nội bộ trên máy** (cho **Antigravity, Claude Desktop, Cursor, Windsurf, VS Code**):
  ```bash
  npm run start
  ```
- **Cách B — Có đường truyền HTTPS public** (cho **Meta Muse App, ChatGPT**):
  - Trên **Windows**: chạy 1 lệnh tự động (tự tạo `ZALO_API_TOKEN`, tự tải `cloudflared`, copy sẵn MCP URL):
    ```powershell
    npm run start:tunnel
    ```
  - Trên **macOS / Linux**: chạy `npm run start` rồi mở tunnel bằng `cloudflared tunnel --url http://127.0.0.1:3456`.

> Luôn giữ cửa sổ PowerShell này mở trong suốt thời gian sử dụng.

### Bước 3: Quét mã QR đăng nhập Zalo (chỉ làm lần đầu)
1. Nếu chưa có phiên đăng nhập, trình duyệt sẽ tự mở **http://127.0.0.1:3456**.
2. Bấm **Đăng nhập bằng QR** → dùng Zalo trên điện thoại quét mã → bấm **Đăng nhập**.
3. Khi góc trên hiện **Đã kết nối & Đang lắng nghe** (chấm xanh) là hoàn tất. Những lần chạy sau sẽ **tự động đăng nhập** từ `data/session.json`.

---

## 2. Cầu nối với các AI Desktop & Web App (MCP)

> **Mẹo nhanh nhất:** Khi bạn mở `http://127.0.0.1:3456`, giao diện Web sẽ **tự động điền đúng đường dẫn tuyệt đối trên máy của bạn** và có sẵn nút **Copy cấu hình MCP** (riêng tab **Antigravity** có sẵn **Prompt cài tự động** — chỉ cần copy dán vào khung chat Antigravity là AI tự cài MCP + Skill giúp bạn). Dưới đây là mẫu cấu hình (thay `<PATH_TO_REPO>` bằng thư mục bạn vừa clone/giải nén):

### Nhóm 1: Antigravity, Claude Desktop, Cursor, Windsurf (`stdio` MCP)

Dùng chung cấu hình `mcpServers`:

```json
{
  "mcpServers": {
    "zalo": {
      "command": "node",
      "args": ["<PATH_TO_REPO>/dist/mcp-stdio.js"],
      "env": {
        "ZALO_DAEMON_URL": "http://127.0.0.1:3456"
      }
    }
  }
}
```

Đặt vào file cấu hình của từng app rồi khởi động lại app:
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
      "args": ["<PATH_TO_REPO>/dist/mcp-stdio.js"],
      "env": {
        "ZALO_DAEMON_URL": "http://127.0.0.1:3456"
      }
    }
  }
}
```

### Nhóm 3: ChatGPT (Web / Desktop / Codex CLI)

- **ChatGPT Web & Desktop (gói Plus/Pro/Team/Enterprise/Edu)**:
  1. Chạy `npm run start:tunnel` ở Bước 2 (hoặc chạy trên VPS có domain HTTPS + `ZALO_API_TOKEN`).
  2. Vào **Settings → Connectors → Developer Mode** trên ChatGPT → thêm Connector với **MCP URL**: `https://<domain-hoac-tunnel>/mcp` và **Bearer Token**: `ZALO_API_TOKEN`.
- **OpenAI Codex CLI (`~/.codex/config.toml`)**:
  ```toml
  [mcp_servers.zalo]
  command = "node"
  args = ["<PATH_TO_REPO>/dist/mcp-stdio.js"]
  ```

### Nhóm 4: Meta Muse (Muse App & Muse Code)

- **Muse App (Settings → Connectors → Add Custom Connector)**:
  1. Chạy `npm run start:tunnel` ở Bước 2.
  2. Dán **MCP Server URL** (`Ctrl + V`): `https://<domain-hoac-tunnel>/mcp`.
  3. Dán **Bearer Token**: giá trị `ZALO_API_TOKEN` hiển thị trên PowerShell (hoặc trong `.env`).
- **Muse Code (Terminal Agent)**:
  ```json
  "mcp_servers": {
    "zalo": {
      "command": "node",
      "args": ["<PATH_TO_REPO>/dist/mcp-stdio.js"],
      "env": {
        "ZALO_DAEMON_URL": "http://127.0.0.1:3456"
      }
    }
  }
  ```

### Nhóm 5: Cherry Studio / MCP Client hỗ trợ Streamable HTTP

- **Streamable HTTP URL**: `http://127.0.0.1:3456/mcp` (hoặc dùng `stdio` như Nhóm 1).

---

## 3. Cầu nối qua API (REST / OpenAPI / AI tự động trực ~4 giây)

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
- **Bảo mật**: Khi đặt `ZALO_API_TOKEN` trong `.env`, các request từ bên ngoài (qua tunnel/VPS) tới `/api/*` và `/mcp` bắt buộc có `Authorization: Bearer <ZALO_API_TOKEN>`, trong khi trình duyệt local tại `127.0.0.1:3456` vẫn truy cập trực tiếp được để quét QR.

### B. AI Bridge Worker (`npm run ai-bridge`) — Tự động đọc & trả lời gần như tức thì

Chạy ở cửa sổ PowerShell thứ 2 (kiểm tra tin chưa đọc mỗi 4 giây qua **Gemini API**, **OpenAI API**, hoặc **Claude API**):

```powershell
# Google Gemini API
$env:AI_PROVIDER="gemini"; $env:GEMINI_API_KEY="..."; $env:AI_AUTO_REPLY="false"; npm run ai-bridge

# OpenAI / ChatGPT API (hoặc Ollama/LM Studio qua OPENAI_BASE_URL)
$env:AI_PROVIDER="openai"; $env:OPENAI_API_KEY="..."; $env:AI_AUTO_REPLY="false"; npm run ai-bridge

# Anthropic Claude API
$env:AI_PROVIDER="claude"; $env:ANTHROPIC_API_KEY="..."; $env:AI_AUTO_REPLY="false"; npm run ai-bridge
```

### C. Dùng Skill `zalo-auto-reply` trong Antigravity (Khuyên dùng — 0 token khi rảnh)

Đây là cách **dễ nhất** trên mọi máy (không cần cấu hình `ANTIGRAVITY_LS_ADDRESS` hay `ANTIGRAVITY_CSRF_TOKEN`):

1. **Cài Skill vào Antigravity** (file `0-Cai-Dat-Lan-Dau.bat` trên Windows sẽ tự copy giúp bạn; hoặc copy thủ công thư mục `skills/zalo-auto-reply` vào):
   - **Windows:** `%USERPROFILE%\.gemini\config\skills\zalo-auto-reply`
   - **macOS / Linux:** `~/.gemini/config/skills/zalo-auto-reply`
2. **Đảm bảo đã gắn MCP `zalo`** trong `~/.gemini/config/mcp_config.json` (hoặc `~/.gemini/antigravity/mcp_config.json`) trỏ tới `<PATH_TO_REPO>/dist/mcp-stdio.js`.
3. **Bật Zalo Listener:** Chạy `1-Chay-Zalo-Listener.bat` (hoặc `npm run start`).
4. **Ra lệnh trong Antigravity:** Nhắn *"Trực và trả lời tin nhắn Zalo giúp tôi"* (hoặc *"Lắng nghe tin nhắn Zalo mới"*). Antigravity sẽ tự chạy vòng lặp local (không tốn token khi không có tin) và tự thức dậy trả lời ngay khi có tin nhắn mới.

### D. Event-driven Antigravity Watcher (`npm run watch:antigravity` / `3-Bat-Antigravity-Watcher.bat`)

Thay vì để AI chạy vòng lặp tốn token, script [src/antigravity-watcher.ts](src/antigravity-watcher.ts) chỉ poll local miễn phí (`GET /api/messages?unreadOnly=true`) mỗi 3 giây. **Chỉ khi thực sự có tin nhắn mới**, nó mới gọi `ConversationService/CreateConversation` (HTTP+JSON local) để tạo hội thoại cho Antigravity xử lý/gợi ý trả lời (hoặc tự trả lời nếu đặt `AGY_AUTO_REPLY=true`).

- Chạy từ terminal **bên trong Antigravity** (nơi `ANTIGRAVITY_LS_ADDRESS` và `ANTIGRAVITY_CSRF_TOKEN` được tự động cấp): `npm run watch:antigravity`.
- Nếu muốn bấm đúp `3-Bat-Antigravity-Watcher.bat` từ bên ngoài: lấy 2 biến đó từ terminal trong Antigravity (`echo $env:ANTIGRAVITY_LS_ADDRESS`, `echo $env:ANTIGRAVITY_CSRF_TOKEN`) và dán vào `.env` (lưu ý: 2 giá trị này đổi mới mỗi lần tắt mở lại Antigravity).

### E. Event-driven Watcher cho ChatGPT & Claude (`npm run watch:all` / `4-Bat-Watcher-ChatGPT-Claude.bat`)

Vì **ChatGPT App/Web** và **Claude Desktop/Web** không mở local HTTP API để tạo hội thoại tự động như Antigravity, [src/multi-watcher.ts](src/multi-watcher.ts) hỗ trợ cấu hình `WATCH_TARGETS` trong `.env` (chỉ kích hoạt khi thực sự có tin nhắn Zalo mới):
- `desktop-notify` (mặc định): Hiện thông báo góc màn hình Windows, tự copy sẵn prompt kèm nội dung tin nhắn vào Clipboard (có thể đặt `WATCH_OPEN_APP=chatgpt` hoặc `claude` để tự mở tab nếu muốn), bạn chỉ cần `Ctrl + V` vào ChatGPT/Claude.
- `chatgpt-api`: Gọi **OpenAI / ChatGPT API** (`OPENAI_API_KEY`) ngay khi có tin mới để soạn nháp hoặc tự động trả lời (`WATCH_AUTO_REPLY=true`).
- `claude-api`: Gọi **Anthropic Claude API** (`ANTHROPIC_API_KEY`) ngay khi có tin mới để soạn nháp hoặc tự động trả lời (`WATCH_AUTO_REPLY=true`).
- `antigravity`: Gọi `ConversationService/CreateConversation` của Antigravity.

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
