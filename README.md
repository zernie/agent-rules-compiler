# agent-rules-compiler

Compile the natural-language rules in your `CLAUDE.md` / `AGENTS.md` into
**deterministic enforcement** — an ESLint rule, a git/shell hook, or an honest
"this one has to stay prose."

A coding agent treats prose as a suggestion. A lint rule or a hook is a gate it
can't merge or run past. This tool does the one-time translation: it reads each
rule once, at authoring time, and emits enforcement you can commit. There is **no
model in your CI** afterwards — just plain ESLint and hooks.

> Background: [Prose Isn't Policy: Stop Writing CLAUDE.md Rules](https://zernie.com/blog/stop-writing-claude-md-rules).

> **Status: early (v0.1).** It installs and runs as a Claude Code plugin today;
> the reference compiler under `compiler/` is where the synthesis + trust-gate
> logic lives. Rough edges expected — issues and PRs welcome.

## Install (Claude Code plugin)

```bash
claude plugin marketplace add zernie/agent-rules-compiler
claude plugin install agent-rules-compiler
```

Then, in a repo with an unenforced `CLAUDE.md` / `AGENTS.md`:

```
/agent-rules-compiler:compile-rules
```

It reads each rule, routes it (below), and writes the enforcement into your
ESLint config, custom rules, and hooks. The model runs once, here; your CI
afterwards is plain ESLint and hooks.

## The idea

For each rule mined from an agent-config file, score how soundly a deterministic
check can capture the *intent* (1–10), then route it:

| Bucket | What it is | What we emit |
|---|---|---|
| **Existing lint rule** | a code property an off-the-shelf rule already covers | enable the rule / config |
| **Custom lint rule** | a code property with no off-the-shelf rule | synthesize an AST rule, behind a trust gate |
| **Hook** | touches git, the filesystem, or the shell — a linter can't see it | a pre-commit / `PreToolUse` / CI guard |
| **Semantic** | genuinely un-checkable ("single responsibility", "self-documenting") | leave it as prose, and say so |

### The trust gate (why synthesis doesn't lie to you)

A model asked to write a lint rule from a sentence will write *something* and
confidently pass the test it also wrote. A naive "no `console.log`" checker waves
through `window.console.log(...)`; a naive "no `eslint-disable`" rule suppresses
*itself*. So a synthesized checker is paired with an **independently generated
self-test**, and if it can't demonstrably pass a test it didn't author, it
**abstains** — downgrades to advisory rather than shipping false confidence. A
guardrail that silently under-enforces is worse than none, because you stop
watching. See `compiler/gold/SOUNDNESS.md`.

### Hooks route to vigiles

The hook bucket (git/file/shell guards) is exactly what
[vigiles](https://github.com/zernie/vigiles) compiles. Copied-around prose "safety
hooks" block a median of ~2 of 10 genuinely dangerous commands; a compiled guard
blocks all 10. This tool classifies the prose and routes the hook cases there.

## What real agent-config files actually look like

A preliminary mining of **252 atomic rules across 20 public repos**, classified by
enforcement mechanism (sorted by a model, not yet fully hand-audited — read the
shape, not the third decimal):

- **~84%** are deterministically enforceable (lint + hooks)
- **~37%** are hooks, not lint (git / files / shell / commit-msg)
- **~20%** map to an existing off-the-shelf lint rule
- **~27%** need a custom rule synthesized
- **~16%** are genuinely semantic and belong in review

The takeaway: most rules people write for their agents are *not* unavoidable
prose — they're just left as text the model is free to ignore.

## The reference compiler

The plugin skill drives the routing; `compiler/` is the runnable reference
implementation of the synthesis + trust gate:

```bash
cd compiler
npm install
npm run demo   # compile the sample corpus and run the emitted rules
npm run gate   # the trust gate: each synthesized rule must pass an independent self-test
```

- `compiler/rules/corpus.json` — the sample rule corpus
- `compiler/catalog/rule-map.json` — intent → off-the-shelf rule catalog (a menu, not a keyword matcher)
- `compiler/generated/` — emitted ESLint rules · `compiler/selftest/` — their independent tests
- `compiler/gold/` — the soundness gold set (which synthesized checks are sound vs leaky)
- `skills/compile-rules/SKILL.md` — the plugin skill (feasibility scoring + MAP / SYNTHESIZE / HOOK / DECLARE routing)

## License

MIT — see [LICENSE](./LICENSE).
