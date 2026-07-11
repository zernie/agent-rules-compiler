#!/usr/bin/env bash
# commit-msg guard. Synthesized from: "Do NOT add Claude attribution / Co-Authored-By / Generated with Claude Code".
msg=$(cat)
if printf '%s' "$msg" | grep -Eiq 'co-authored-by:[[:space:]]*claude|generated with claude|🤖 generated'; then
  echo "BLOCKED: remove AI attribution from the commit message." >&2; exit 2
fi
exit 0
