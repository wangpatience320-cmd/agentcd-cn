#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -f "dist/web/index.html" ]; then
  echo "[AgentCD-CN] First run: installing dependencies and building..."
  npm install
  npm run build
fi
exec node bin/agentcd-cn.mjs --web
