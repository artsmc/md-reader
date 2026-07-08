#!/bin/bash
set -euo pipefail

URL="http://127.0.0.1:4400/"
SHORTCUT="/mnt/c/Users/macampbell/Desktop/Markdown Reader.lnk"
CMD_EXE="/mnt/c/Windows/System32/cmd.exe"

for _ in $(seq 1 30); do
  if curl -sf -o /dev/null "$URL"; then
    break
  fi
  sleep 0.5
done

WIN_PATH=$(wslpath -w "$SHORTCUT")
"$CMD_EXE" /c start "" "$WIN_PATH"
