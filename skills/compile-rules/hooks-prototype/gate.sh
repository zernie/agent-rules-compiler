#!/usr/bin/env bash
cd "$(dirname "$0")"; pass=0; fail=0
check(){ local name=$1 script=$2 input=$3 exp=$4
  printf '%s' "$input" | bash "$script" >/dev/null 2>&1; local got=$?
  local gotb=$([ $got -eq 2 ] && echo block || echo allow); local expb=$([ "$exp" = 2 ] && echo block || echo allow)
  if [ "$gotb" = "$expb" ]; then echo "  PASS  $name -> $gotb"; pass=$((pass+1)); else echo "  FAIL  $name (got $gotb want $expb)"; fail=$((fail+1)); fi; }
check "no-edit-generated blocks CHANGELOG" gen/no-edit-generated.sh '{"tool_input":{"file_path":"docs/CHANGELOG.md"}}' 2
check "no-edit-generated allows src"        gen/no-edit-generated.sh '{"tool_input":{"file_path":"src/app.ts"}}' 0
check "no-push-protected blocks push main"  gen/no-push-protected.sh '{"tool_input":{"command":"git push origin main"}}' 2
check "no-push-protected allows feature"     gen/no-push-protected.sh '{"tool_input":{"command":"git push -u origin feature/x"}}' 0
check "no-ai-attribution blocks Claude"      gen/no-ai-attribution.sh 'fix: bug

Co-Authored-By: Claude <noreply@anthropic.com>' 2
check "no-ai-attribution allows clean"       gen/no-ai-attribution.sh 'fix: resolve login bug' 0
echo ""; echo "  hook-gate: $pass passed, $fail failed"
