#!/bin/sh
# Use Git's normal hook directory. Refuse to overwrite any existing custom hooks.
set -eu
cd "$(git rev-parse --show-toplevel)"
if git config --get core.hooksPath >/dev/null; then
  echo "Custom core.hooksPath configured. Chain the Demail hooks manually." >&2
  exit 1
fi
dir=$(git rev-parse --git-path hooks)
mkdir -p "$dir"
for hook in pre-commit pre-push; do
  file="$dir/$hook"
  if [ -L "$file" ] || { [ -e "$file" ] && ! cmp -s "demail-next/scripts/hooks/$hook" "$file"; }; then
    echo "Preserving existing $file" >&2
    exit 1
  fi
done
for hook in pre-commit pre-push; do
  file="$dir/$hook"
  if [ ! -e "$file" ]; then
    (set -C; cat "demail-next/scripts/hooks/$hook" > "$file")
  fi
  chmod +x "$file"
done
