# agent-rules-compiler — moved into vigiles

> **⚠️ This repository is archived. The rule-compiler engine now lives in
> [vigiles](https://github.com/zernie/vigiles), under
> [`rule-enforcer/`](https://github.com/zernie/vigiles/tree/main/rule-enforcer)
> (package `@vigiles/rule-enforcer`).**
>
> It was folded into the vigiles monorepo on 2026-07-14 to avoid maintaining two
> homes for the same engine. The code here is a historical snapshot and no longer
> receives fixes — go to vigiles for the current version, the two-stage trust
> gate, and issues/PRs.

Why prose fails, and what this compiles it into:
[Prose Isn't Policy: Stop Writing CLAUDE.md Rules](https://zernie.com/blog/stop-writing-claude-md-rules)

---

## Historical README (snapshot before the fold)

**A coding agent treats your CLAUDE.md rules as suggestions. This compiles them
into lint rules and hooks it can't ignore.**

Point it at an AGENTS.md or CLAUDE.md. Get one PR back: ESLint config, custom
rules, and git hooks that enforce what used to be just text. It runs **once** —
no model in your CI afterward.

### In three numbers

- **84%** of real agent-config rules are enforceable — people just leave them as
  ignorable text.
- **84–96%** of lint rules an LLM writes are silently wrong. This tool catches
  that and refuses to ship them.
- **$0** at runtime — the model runs once, at compile time. Your CI is plain
  ESLint and hooks.

### What each rule becomes

| Your rule | Becomes |
|---|---|
| "no `as any`", "never import from legacy/" | an existing ESLint rule, or a restricted-syntax rule configured |
| a code check with no off-the-shelf rule | a synthesized rule — **only if it survives the gate** |
| "never push to main", "test before commit" | a git or pre-tool hook the agent can't run past |
| "single responsibility", "self-documenting" | left as prose — and **told to you**, not silently dropped |

That last row is the point: it reports what it can't enforce instead of faking
it.

### It won't ship a checker that lies

Every synthesized rule is run against an adversarial gold set it **didn't
write** — aliased calls, the pattern hidden in a string or comment, clean
lookalikes. It must score perfect precision and recall:

- **Passes → ships.**
- **Passes its own test but leaks on the gold → abstains**, downgraded to
  advisory.

## License

MIT — see [LICENSE](./LICENSE).
