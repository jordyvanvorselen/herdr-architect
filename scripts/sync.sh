#!/bin/sh
set -eu

repo="$(cd "$(dirname "$0")/.." && pwd)"
src="$repo/mods/architect"
dst="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/architect"

mkdir -p "$dst"
rsync -a --delete --exclude jsconfig.json --exclude gpui-kit.d.ts "$src/" "$dst/"
echo "synced $src -> $dst"

if [ -f "$dst/main.js" ]; then
  herdr-app check "$dst"
else
  echo "no main.js yet: skipped herdr-app check"
fi
