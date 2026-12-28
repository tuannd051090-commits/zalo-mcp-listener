#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "=========================================================="
echo "  CAI DAT & CHAY - ZALO PERSONAL LISTENER + MCP SERVER"
echo "=========================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "[Error] Node.js not found. Please install Node.js >= 18 from https://nodejs.org/"
  exit 1
fi

if [ ! -f ".env" ]; then
  cp ".env.example" ".env"
  echo "[Setup] Created .env from .env.example"
fi

node -e "const fs=require('fs'),c=require('crypto');let s=fs.readFileSync('.env','utf8');if(/^ZALO_API_TOKEN=\s*$/m.test(s)){const t=c.randomBytes(16).toString('hex');s=s.replace(/^ZALO_API_TOKEN=\s*$/m,'ZALO_API_TOKEN='+t);fs.writeFileSync('.env',s);console.log('[Setup] Generated random ZALO_API_TOKEN in .env');}"

if [ ! -d "node_modules" ]; then
  echo "[Setup] Running npm install..."
  if ! npm install; then
    echo "[Warn] Retrying with --legacy-peer-deps..."
    rm -rf package-lock.json node_modules
    npm install --legacy-peer-deps
  fi
fi

if [ ! -f "dist/daemon.js" ]; then
  echo "[Setup] Building TypeScript..."
  npm run build
fi

if [ -f "skills/zalo-auto-reply/SKILL.md" ] && [ -d "$HOME/.gemini" ]; then
  mkdir -p "$HOME/.gemini/config/skills/zalo-auto-reply"
  cp "skills/zalo-auto-reply/SKILL.md" "$HOME/.gemini/config/skills/zalo-auto-reply/SKILL.md"
  echo "[Skill] Installed zalo-auto-reply skill into Antigravity!"
fi

echo "[Start] Starting Zalo Personal Listener..."
npm run start
