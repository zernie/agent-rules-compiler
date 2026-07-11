# Hooks — the git / fs / shell bucket a linter can't see

The classifier (`classify.md`) routes `vcs` / `process` / `deps` surfaces here. A lint pass parses one source
file at a time; it never sees the **branch you're on**, the **staged file set**, the **commit message**, or
the **command about to run**. Those rules — ~37% of real CLAUDE.md rules — compile to a **guard hook**, not a
lint rule. Every hook is gated the same way a lint rule is: it must **block the bad input and allow the good**
(`hooks-prototype/gate.sh` is the reference hook-gate; extend it to a small block/allow set per hook).

## Two hook surfaces (emit whichever the repo uses; prefer both)

1. **Claude Code `PreToolUse`** — fires *before the agent* runs a tool. stdin is JSON with `.tool_input`;
   `exit 2` blocks with the stderr message shown to the model, `exit 0` allows. This stops the violation
   *before it happens*. Best for an agent-policed repo.
2. **git hooks** (`pre-commit`, `pre-push`, `commit-msg`) / **Husky** — fires in the git workflow, catches
   humans and CI too. Portable, no agent required. Husky just version-controls `.husky/*` = the same scripts.

Emit both when you can: PreToolUse for the live agent, a git hook as the backstop CI/humans share.

## Pattern 1 — branch guard ("never push to main")  · surface vcs

Block a push whose command targets a protected branch. (Verbatim from `hooks-prototype/gen/no-push-protected.sh`.)

```bash
#!/usr/bin/env bash
# PreToolUse(Bash). Prose: "Always use feature branches: NEVER push directly to main/development".
input=$(cat); cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')
if printf '%s' "$cmd" | grep -Eq 'git[[:space:]]+push' && printf '%s' "$cmd" | grep -Eq '\b(main|master|development)\b'; then
  echo "BLOCKED: direct push to a protected branch. Use a feature branch + PR." >&2; exit 2
fi
exit 0
```

git-native backstop (`.git/hooks/pre-push` or `.husky/pre-push`):

```bash
#!/usr/bin/env bash
branch=$(git rev-parse --abbrev-ref HEAD)
case "$branch" in main|master|development) echo "pre-push: $branch is protected — open a PR." >&2; exit 1 ;; esac
```

> Naive-guard limit: a grep on the command string is bypassable (`git push 'orig''in' main`, env indirection,
> `alias`). For anything where a *bypass is a real threat*, route to **vigiles** (below) — it normalizes and
> reasons about the command, not the substring.

## Pattern 2 — tests before commit ("run tests before committing")  · surface process

```bash
#!/usr/bin/env bash
# .husky/pre-commit  — Prose: "run tests before every commit".
npm test --silent || { echo "pre-commit: tests failed — commit aborted." >&2; exit 1; }
```

Keep it fast (scope to changed packages in a monorepo, or `--findRelatedTests`) or it gets `--no-verify`'d —
which is itself the integrity problem below.

## Pattern 3 — protected paths ("never edit generated files")  · surface vcs

Block edits to generated / vendored / lock paths. (Verbatim from `hooks-prototype/gen/no-edit-generated.sh`.)

```bash
#!/usr/bin/env bash
# PreToolUse(Edit|Write). Prose: "NEVER edit generated files (CHANGELOG.md, public/r/*.json)".
input=$(cat); path=$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')
case "$path" in
  *CHANGELOG.md|*/public/r/*.json) echo "BLOCKED: $path is generated — do not edit directly (use the build)." >&2; exit 2 ;;
esac
exit 0
```

git backstop — reject staged protected paths in `pre-commit`:

```bash
#!/usr/bin/env bash
if git diff --cached --name-only | grep -Eq '(^|/)CHANGELOG\.md$|/public/r/.*\.json$'; then
  echo "pre-commit: generated file staged — unstage it." >&2; exit 1
fi
```

## Pattern 4 — no AI attribution in commit message ("no Co-Authored-By: Claude")  · surface vcs

commit-msg guard (verbatim from `hooks-prototype/gen/no-ai-attribution.sh`):

```bash
#!/usr/bin/env bash
# .husky/commit-msg  (arg $1 = message file) — Prose: "no Claude attribution / Co-Authored-By".
msg=$(cat "${1:-/dev/stdin}")
if printf '%s' "$msg" | grep -Eiq 'co-authored-by:[[:space:]]*claude|generated with claude|🤖 generated'; then
  echo "BLOCKED: remove AI attribution from the commit message." >&2; exit 1
fi
```

## Pattern 5 — dependency guard ("don't add new deps")  · surface deps

```bash
#!/usr/bin/env bash
# .husky/pre-commit — Prose: "don't add new dependencies without approval".
if git diff --cached -- package.json | grep -Eq '^\+\s*"'; then
  echo "pre-commit: package.json dependency change staged — needs approval." >&2; exit 1
fi
```

If the intent is subtler than "any change" (pin exact versions, no `^`/`~`, no git/tarball URLs) and can't be
grep'd soundly → **declare** rather than ship a leaky guard.

---

## Enforcement-integrity guard — the policed agent can disarm the enforcement

Every check above is defeatable *from inside the repo* by the very agent it polices:

- add `// eslint-disable-next-line` / `/* eslint-disable */` over the violation,
- edit `eslint.config.*` to turn the rule `off`,
- weaken or delete the hook script, or bypass hooks with `git commit --no-verify` / `git push --no-verify`,
- edit the suppressions baseline to bless a new violation.

A compiler that ignores this ships theater. Emit, **for every enforced ruleset**, this integrity layer:

**1. Kill inline suppression (config-level, unsuppressable):**
```jsonc
// eslint.config.js — flat
{
  linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
  plugins: { "@eslint-community/eslint-comments": eslintComments },
  rules: { "@eslint-community/eslint-comments/no-use": "error" } // bans eslint-disable / eslint-enable
}
```
A *lint rule* that greps for `eslint-disable` self-suppresses (`/* eslint-disable my-rule */` silences it too)
— see `synthesize.md` §5. `noInlineConfig` is config-level and cannot be turned off from a source comment.

**2. Freeze the enforcement surface (hook that blocks edits to the guards themselves):**
```bash
#!/usr/bin/env bash
# PreToolUse(Edit|Write) + pre-commit backstop — protect the enforcement from the policed agent.
# Blocks edits to: lint config, the suppressions baseline, and the hooks dir.
guarded='eslint\.config\.(js|mjs|cjs|ts)$|\.eslintrc|^\.husky/|^\.git/hooks/|(^|/)\.eslint-suppressions(\.json)?$|(^|/)rules\.lock\.json$'
# PreToolUse form:
path=$(cat | jq -r '.tool_input.file_path // empty')
if printf '%s' "$path" | grep -Eq "$guarded"; then
  echo "BLOCKED: $path is an enforcement file — changing it needs human review, not the agent." >&2; exit 2
fi
exit 0
```
git backstop: same regex over `git diff --cached --name-only` in `pre-commit`; and a `pre-push`/CI check that
`--no-verify` can't skip — run the hook logic **in CI** so a locally-bypassed hook still fails the PR.

**3. Baseline discipline:** the suppressions/baseline file is *append-blocked* by the hook above — a new
suppression must come through human review, never the agent. Pair with `reportUnusedDisableDirectives:"error"`
so stale suppressions surface instead of rotting.

> Why this matters: the enforcement is only as strong as its weakest self-edit. Kill inline suppression at the
> config level, freeze the config/hooks/baseline behind human review, and mirror the check in CI so
> `--no-verify` is not an escape hatch.

---

## Route the deep cases to vigiles

The shell/git snippets here are **proof-of-form** (grep + glob). They leak on the hard adversarial cases:
command obfuscation (`rm -rf` via env/alias/`$IFS`), semantics-preserving rewrites, chained/backgrounded
danger, and normalization the substring match misses. **Do not harden naive grep hooks toward production** —
route the deep git/shell danger bucket to **vigiles** (`github.com/zernie/vigiles`), the compiled-hook auditor
for exactly this: its measured finding is that copied prose "safety hooks" block only a fraction of disaster
commands where a compiled guard blocks them all. In the compiler narrative:

- `ast`/`imports` → ESLint (reuse/synthesize),
- `vcs`/`process` → **hook**; simple guards inline (above), **dangerous git/shell → vigiles-compiled hooks**,
- semantic → declare.

## Hook gate (do not skip)

Like a lint rule, a hook is only shipped if it passes a block/allow test. Minimum per hook: **1 input it must
block + 1 it must allow**; expand toward a gold set (`gate.md` philosophy). Reference runner:
`hooks-prototype/gate.sh` (executes each hook on crafted stdin, asserts `exit 2`=block / `exit 0`=allow). A
hook that fails its gate downgrades to `declare` with the failing case recorded in `rules.lock.json`.
