#!/bin/sh
set -eu

herdr_home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
dst="$herdr_home/mods/architect"
data="$herdr_home/data/architect"
link="$HOME/.local/bin/architect"

purge=no
case "${1:-}" in
  "") ;;
  --purge) purge=yes ;;
  *) echo "Usage: uninstall.sh [--purge]   --purge also deletes drafts, reviewed versions and preferences" >&2; exit 2 ;;
esac

case "$(readlink "$link" 2>/dev/null || true)" in
  */mods/architect/bin/architect.mjs)
    rm "$link"
    echo "removed $link"
    ;;
esac

# The same folders as harnesses() in bin/architect.mjs.
for agent in \
  "${CLAUDE_CONFIG_DIR:-$HOME/.claude}" \
  "${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}" \
  "${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}" \
  "${HERMES_HOME:-$HOME/.hermes}"
do
  for name in architect inspect; do
    skill="$agent/skills/$name"
    if [ -L "$skill" ]; then
      echo "note: $skill is a link, left as it is"
    elif grep -qs "architect guide" "$skill/SKILL.md"; then
      rm "$skill/SKILL.md"
      rmdir "$skill" 2>/dev/null || echo "note: $skill holds other files, left as it is"
      echo "removed the /$name skill from $skill"
    fi
  done
done

if [ -d "$dst" ]; then
  rm -r "$dst"
  echo "removed $dst"
fi

if [ "$purge" = yes ] && [ -d "$data" ]; then
  rm -r "$data"
  echo "removed $data"
elif [ -d "$data" ]; then
  echo "kept your drafts, reviewed versions and preferences in $data (--purge deletes them)"
fi
