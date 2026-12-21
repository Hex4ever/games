#!/bin/bash
# Double-click to start Brothers in Arms on this Mac.
cd "$(dirname "$0")"
export NVM_DIR="$HOME/.nvm"
if ! command -v node >/dev/null 2>&1 && [ -s "$NVM_DIR/nvm.sh" ]; then . "$NVM_DIR/nvm.sh"; fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install it from https://nodejs.org (LTS) and double-click this file again."
  read -n 1 -s -r -p "Press any key to close"; exit 1
fi
if [ ! -d node_modules ]; then echo "Installing game dependencies (first run only)..."; npm install || exit 1; fi
if [ ! -f dist/index.html ]; then npm run build || exit 1; fi
( sleep 2; open "http://localhost:3000" ) &
npm start
