#!/bin/sh
set -eu

repo="$(cd "$(dirname "$0")/.." && pwd)"
dst="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/architect"
bin_dir="$HOME/.local/bin"
claude_home="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
skill="$claude_home/skills/architect"

for tool in node rsync herdr-app; do
  command -v "$tool" >/dev/null 2>&1 || { echo "error: $tool is not on your PATH. Nothing was installed; see docs/install.md." >&2; exit 1; }
done

"$repo/scripts/sync.sh"
chmod +x "$dst/bin/architect.mjs"
mkdir -p "$bin_dir"
ln -sf "$dst/bin/architect.mjs" "$bin_dir/architect"
echo "linked $bin_dir/architect -> $dst/bin/architect.mjs"

if [ ! -d "$claude_home" ]; then
  echo "note: no Claude Code folder at $claude_home, so the /architect skill was not installed"
elif [ -L "$skill" ]; then
  echo "note: $skill is a link, left as it is"
elif [ -e "$skill" ] && ! grep -qs "architect guide" "$skill/SKILL.md"; then
  echo "note: $skill is another skill, left as it is"
else
  mkdir -p "$skill"
  cp "$repo/mods/architect/skill/SKILL.md" "$skill/SKILL.md"
  echo "installed the /architect skill in $skill"
fi

for tool in d2 rsvg-convert; do
  command -v "$tool" >/dev/null 2>&1 || echo "note: $tool is not on your PATH; diagrams need d2, PNG output needs rsvg-convert (brew install d2 librsvg)"
done
case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) echo "note: $bin_dir is not on your PATH, so the architect command will not be found" ;;
esac
