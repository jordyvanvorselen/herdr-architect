#!/bin/sh
set -eu

repo="$(cd "$(dirname "$0")/.." && pwd)"
dst="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/architect"

for tool in node rsync herdr-app; do
  command -v "$tool" >/dev/null 2>&1 || { echo "error: $tool is not on your PATH. Nothing was installed; see docs/install.md." >&2; exit 1; }
done

"$repo/scripts/sync.sh"
node "$dst/bin/architect.mjs" setup
