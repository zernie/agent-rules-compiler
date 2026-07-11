# agent-rules-compiler

**A coding agent treats your `CLAUDE.md` rules as suggestions. This compiles
them into lint rules and hooks it can't ignore.**

Point it at an `AGENTS.md` / `CLAUDE.md`. Get one PR back: ESLint config, custom
rules, and git hooks that enforce what used to be just text. It runs **once** —
no model in your CI afterward.

> Why prose fails: [Prose Isn't Policy: Stop Writing CLAUDE.md Rules](https://zernie.com/blog/stop-writing-claude-md-rules)

## In three numbers

- **84%** of real agent-config rules are enforceable — people just leave them as
  ignorable text.
- **84–96%** of lint rules an LLM writes are silently wrong. This tool catches
  that and refuses to ship them.
- **$0** at runtime — the model runs once, at compile time. Your CI is plain
  ESLint + hooks.

## Try it

```bash
claude plugin marketplace add zernie/agent-rules-compiler
claude plugin install agent-rules-compiler
```

Then, in a repo with an unenforced `CLAUDE.md`:

```
/agent-rules-compiler:compile-rules
```

You get one reviewable PR: the ESLint changes, any custom rules with their
tests, the hooks, and a table saying what got enforced and what couldn't.

## What each rule becomes

| Your rule | Becomes |
|---|---|
| "no `as any`", "never import from `legacy/`" | an existing ESLint rule, or `no-restricted-*` configured |
| a code check with no off-the-shelf rule | a synthesized rule — **only if it survives the gate** |
| "never push to `main`", "test before commit" | a git / PreToolUse hook the agent can't run past |
| "single responsibility", "self-documenting" | left as prose — and **told to you**, not silently dropped |

That last row is the point: it reports what it *can't* enforce instead of
faking it.

## It won't ship a checker that lies

Ask an LLM to write a lint rule and it passes the test it wrote itself — then
waves through `window.console.log(...)`, or flags the word "eslint-disable"
sitting inside a comment. **We measured it: 84–96% of synthesized checkers
silently leak.**

So nothing ships on its own word. Every synthesized rule is run against an
adversarial gold set it **didn't write** — aliased calls, the pattern hidden in
a string or comment, clean lookalikes. It must score perfect precision *and*
recall:

- **Passes → ships.**
- **Passes its own test but leaks on the gold → abstains**, downgraded to
  advisory. That's the exact silent failure a one-stage gate would have shipped.

See it live: `cd compiler && npm run gate`.

## Dig in

```bash
cd compiler && npm install
npm run demo   # compile the sample corpus and run the emitted rules
npm run gate   # the two-stage trust gate
```

- `compiler/gold/` — the soundness gold set · `SOUNDNESS.md` — sound vs leaky
- `skills/compile-rules/SKILL.md` — the full pipeline (classify → reuse →
  synthesize → gate → dry-run → manifest)

Related: for the hardest case — deciding whether an arbitrary shell command is
`rm -rf` in disguise, which a `grep` hook can't do safely — the report points
you at the sibling project [vigiles](https://github.com/zernie/vigiles). That's
a suggestion in the output, **not a dependency**; this tool has none on it.

> **Status: early (v0.1).** Installs and runs as a Claude Code plugin today.
> Issues and PRs welcome.

## License

MIT — see [LICENSE](./LICENSE).
