#!/usr/bin/env bash
# Renders every mockups/NN-*.html to docs/images/NN-*.png with headless Chrome (or Edge).
# Usage: bash mockups/render.sh [file-glob]   e.g. bash mockups/render.sh "03-*"
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../docs/images"
mkdir -p "$out"

browser="${BROWSER_BIN:-}"
for b in "/c/Program Files/Google/Chrome/Application/chrome.exe" \
         "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
         "$(command -v google-chrome 2>/dev/null || true)" "$(command -v chromium 2>/dev/null || true)"; do
  [ -z "$browser" ] && [ -n "$b" ] && [ -x "$b" ] && browser="$b"
done
[ -z "$browser" ] && { echo "No Chrome/Edge found; set BROWSER_BIN" >&2; exit 1; }

to_url() { if command -v cygpath >/dev/null; then echo "file:///$(cygpath -m "$1")"; else echo "file://$1"; fi; }
to_os()  { if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }

for f in "$here"/${1:-[0-9][0-9]-*}.html; do
  name="$(basename "$f" .html)"
  # A page may set its own size: <meta name="render-size" content="1752x1240">
  size="$(grep -o 'name="render-size" content="[0-9]*x[0-9]*"' "$f" | grep -o '[0-9]*x[0-9]*' | tr x , || true)"
  "$browser" --headless=new --disable-gpu --hide-scrollbars --no-first-run \
    --user-data-dir="$(to_os "${TMPDIR:-/tmp}/mockup-render-profile")" \
    --force-device-scale-factor=1.5 --window-size="${size:-1752,808}" \
    --screenshot="$(to_os "$out/$name.png")" "$(to_url "$f")" >/dev/null 2>&1
  echo "rendered $name.png"
done
