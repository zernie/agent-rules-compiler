#!/usr/bin/env bash
# PreToolUse(Edit|Write) guard. Synthesized from: "NEVER edit generated files (CHANGELOG.md, public/r/*.json)".
input=$(cat); path=$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')
case "$path" in
  *CHANGELOG.md|*/public/r/*.json) echo "BLOCKED: $path is generated — do not edit directly (use the build)." >&2; exit 2 ;;
esac
exit 0
