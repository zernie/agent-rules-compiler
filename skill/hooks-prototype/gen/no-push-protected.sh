#!/usr/bin/env bash
# PreToolUse(Bash) guard. Synthesized from: "Always use feature branches: NEVER push directly to main/development".
input=$(cat); cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')
if printf '%s' "$cmd" | grep -Eq 'git[[:space:]]+push' && printf '%s' "$cmd" | grep -Eq '\b(main|master|development)\b'; then
  echo "BLOCKED: direct push to a protected branch. Use a feature branch + PR." >&2; exit 2
fi
exit 0
