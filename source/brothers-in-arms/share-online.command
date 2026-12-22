#!/bin/bash
# Gives you a public link for friends outside your Wi-Fi. Keep start-game.command running too.
export PATH="$HOME/.homebrew/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared is not installed. Run:  brew install cloudflared   then double-click this file again."
  read -n 1 -s -r -p "Press any key to close"; exit 1
fi
echo "Creating a public link... send the https://....trycloudflare.com address to your friends."
cloudflared tunnel --url http://localhost:3000
