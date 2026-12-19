#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v codex >/dev/null || ! command -v node >/dev/null; then
  echo "Install Node.js 24 or newer and OpenAI Codex CLI, then try again."
  exit 1
fi
if [ ! -f web/dist/index.html ]; then
  (cd web && npm ci --ignore-scripts && npm run build)
fi
if ! codex login status; then
  codex login
fi
echo "Your browser will open automatically. Keep this window open. Press Control-C to stop."
export PORT=0
exec node server.mjs --open
