#!/bin/zsh
# Double-click to start. Keep this window open while you use the app.
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
command -v node >/dev/null || { echo "Node.js is needed: https://nodejs.org"; read -k1; exit 1; }
[ -d node_modules ] || npm install --no-fund --no-audit
(sleep 1; open "http://localhost:4477") &
node server.js || read -k1
