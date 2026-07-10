# Classify — step 0: prose rule → IR → bucket

Before any ladder, parse each atomic prose rule into a small IR, then route by **surface**. The whole point
of this step is HONESTY: most CLAUDE.md files mix code rules ("no `as any`") with git/shell rules ("never
push to main") and pure-semantic rules ("write self-documenting code"). Forcing all three into ESLint is how
you ship green checks that enforce nothing. Classify first; route to the cheapest bucket that can actually see
the rule; declare the rest.

## The IR

For each rule emit:

```jsonc
{
  "surface":    "ast" | "imports" | "vcs" | "process" | "deps" | "docs",
  "polarity":   "forbid" | "require",         // "never X" vs "always X"
  "target":     "the concrete thing",          // console.log · main branch · as-any cast · a comment
  "exceptions": ["unless genuinely necessary"], // KEEP qualifiers verbatim — they change routing
  "language":   "ts" | "js" | "shell" | "any" | "other"
}
```

Parsing tips:
- **surface** = *where the rule lives*, not what it's about. "Don't import from `legacy/`" is about legacy
  code but its surface is `imports`. "Never edit `CHANGELOG.md`" is about a file but its surface is `vcs/fs`
  (a linter never sees a file edit) → `vcs`.
- **polarity** — `require` rules ("always use named exports") usually invert to a `forbid` selector ("no
  default export"); note the inversion in `target`.
- **target** — the smallest concrete noun a check can key on. If you can't name one, the rule is probably
  `docs`/semantic → declare.
- **exceptions** — any "unless / except / when / prefer" clause. A rule *with* a soft qualifier
  ("avoid comments **unless** the logic is complex") is almost always semantic → `docs` → declare. Do NOT
  drop the qualifier to make the rule look mechanizable.
- **language** — non-JS/TS (`shell`, `python`, `go`, `other`) means the ESLint backend can't run it.

## Decision table — surface → bucket → reference

| surface | what it is | bucket route | reference |
|---|---|---|---|
| **ast** | a code shape: a call, construct, keyword, cast (`no as any`, `no console`, `no default export`) | ESLint ladder: MAP → CONFIGURE → SYNTHESIZE | `reuse.md`, then `synthesize.md` |
| **imports** | a module / path / layer boundary (`no lodash`, `domain !→ infra`, `no import from legacy/`) | ESLint ladder (mostly `no-restricted-imports` / `import/no-restricted-paths`) | `reuse.md` §b2/§c |
| **vcs** | git or filesystem the lint pass can't see (`never push to main`, `never edit generated files`, `no Co-Authored-By`) | **HOOK** | `hooks.md` |
| **process** | a shell/command/ordering rule (`run tests before commit`, `no force-push`, `never run rm -rf`) | **HOOK** (deep/danger → vigiles) | `hooks.md` |
| **deps** | dependency/lockfile management (`don't add new deps`, `pin exact versions`, `no network installs`) | **HOOK** on `package.json`/lockfile, else DECLARE | `hooks.md` |
| **docs** | semantic / stylistic intent with no crisp shape (`self-documenting code`, `avoid comments unless complex`, `prefer composition`, `keep it simple`) | **DECLARE** | — (advisory prose) |
| any surface, **language ≠ js/ts** | rule is real but the JS backend can't run it (`shell`, `python`, `go`) | **DECLARE out-of-scope** (Semgrep = planned backend, `synthesize.md`) | — |

Bucket → status wiring: `map`/`configure`/`synthesize`/`hook` → aim for `shipped` (must pass the gate first,
see `gate.md`/`hooks.md`); a rule that fails its gate downgrades to `declare` with `status:"declared"` and the
counterexample recorded. Semantic residue emitted at most as `warn` → `status:"advisory"`.

## The honesty rule

- If you can't name a crisp `target`, or the rule hinges on an `exceptions` qualifier, or a synthesized proxy
  would just be gamed (complexity caps, "keep functions small") → **`docs` → declare**. Do not manufacture a
  selector that runs green over a semantic rule; that is the single most common way naive compilation lies.
- If `language` is non-JS/TS → **declare out-of-scope**, name the reason (`"bash rule — no JS backend; Semgrep
  planned"`). Better an honest miss than a checker that never sees the file.
- When unsure between `ast`/`imports` and `vcs`/`process`, ask: *can ESLint see this while parsing one source
  file?* Import bans, casts, calls → yes (ast/imports). Branch, staged files, commit message, command string,
  file-existence → no (vcs/process → hook).

## Worked examples

| prose | IR (abbrev) | surface | bucket | landing |
|---|---|---|---|---|
| "no `as any`" | forbid · as-any cast · ts | **ast** | map | `@typescript-eslint/no-explicit-any` (reuse §a) |
| "never use `console.log`" | forbid · console call · ts/js | **ast** | map→configure | `no-console`; aliasing → synthesize |
| "never `JSON.parse` — use safeParse" | forbid · JSON.parse call | **ast** | configure | `no-restricted-syntax` selector (reuse §b1) |
| "domain must not import infra" | forbid · infra import from domain | **imports** | configure | `no-restricted-imports` files-scoped / `import/no-restricted-paths` |
| "don't import lodash" | forbid · lodash module | **imports** | configure | `no-restricted-imports` paths |
| "never push to main" | forbid · push to main | **vcs** | **hook** | pre-push branch guard (`hooks.md`) |
| "run tests before every commit" | require · tests-pass before commit | **process** | **hook** | pre-commit test gate (`hooks.md`) |
| "never edit generated files (CHANGELOG.md)" | forbid · edit generated path | **vcs** | **hook** | PreToolUse / pre-commit protected-paths guard |
| "no Co-Authored-By: Claude in commits" | forbid · attribution in commit msg | **vcs** | **hook** | commit-msg guard (`hooks.md`) |
| "no `eslint-disable`" | forbid · inline suppression | **ast/vcs** | configure + **hook** | `eslint-comments/no-use` + `noInlineConfig` + config-integrity hook (`hooks.md`) |
| "don't add new dependencies without approval" | forbid · new dep in package.json | **deps** | **hook** | pre-commit diff-guard on `package.json`/lockfile |
| "run linters in Python code too" | require · lint python | any · **python** | **declare** | out-of-scope (no JS backend; Semgrep planned) |
| "avoid comments unless the logic is complex" | forbid · comments · exception! | **docs** | **declare** | semantic — advisory prose, not a check |
| "write self-documenting code" | require · readability | **docs** | **declare** | semantic — declare |
| "prefer composition over inheritance" | require · composition | **docs** | **declare** | proxy (`no extends`) misfires on intent → declare |

## Output

One IR record per rule feeds the router; the router's decision + the emitted artifact + its gate result land
in `rules.lock.json` (schema: `templates/rules.lock.schema.json`), one entry per prose line.
