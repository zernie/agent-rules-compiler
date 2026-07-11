# agent-rules-compiler

**Your `CLAUDE.md` / `AGENTS.md` rules are suggestions. This turns them into gates.**

A coding agent treats prose as advice it can ignore. A lint rule or a git hook
is something it can't merge or run past. This tool reads each rule once, at
authoring time, and emits the enforcement you commit — ESLint config, custom
rules, hooks. After that there's **no model in your CI**, just plain lint and
hooks.

> Background: [Prose Isn't Policy: Stop Writing CLAUDE.md Rules](https://zernie.com/blog/stop-writing-claude-md-rules).

## Why bother

- **~84% of the rules people write for their agents are actually enforceable** —
  they're just left as text the model is free to skip. (From mining 252 rules
  across 20 public repos.)
- **A model asked to "write a lint rule for this" is wrong 84–96% of the time** —
  it writes a checker, passes the test it also wrote, then misses the real
  violation. This tool measures that and **abstains instead of shipping a false
  green** (see below).
- **One-time compile, zero runtime cost.** The LLM runs once, here. Your CI is
  plain ESLint + hooks — nothing to pay for, nothing to trust at merge time.

## Quickstart

```bash
claude plugin marketplace add zernie/agent-rules-compiler
claude plugin install agent-rules-compiler
```

Then, in a repo with an unenforced `CLAUDE.md` / `AGENTS.md`:

```
/agent-rules-compiler:compile-rules
```

It reads each rule, routes it, and opens one PR: the ESLint changes, any custom
rules with their tests, the hooks, and a report table saying exactly what got
enforced and what couldn't.

## What happens to each rule

| Your rule | Becomes |
|---|---|
| "no `as any`", "never import from `legacy/`" | an **existing** ESLint rule enabled, or `no-restricted-*` configured |
| a code property with no off-the-shelf rule | a **synthesized** AST rule — but only if it clears the gate below |
| "never push to `main`", "run tests before commit" | a **git / PreToolUse hook** the agent can't run past |
| "single responsibility", "self-documenting" | left as prose — **and told to you honestly**, not silently dropped |

The credibility is in that last row: the tool reports what it *can't* enforce
instead of pretending.

## The one result that matters: it won't ship a checker that lies

Ask a model to synthesize a lint rule and it will pass the test it wrote itself,
then wave through `window.console.log(...)` for a "no console" rule, or
false-flag the word "eslint-disable" sitting inside a comment. We measured this:
**84–96% of synthesized checkers silently leaked.**

So nothing synthesized ships on its own word. Every checker is *executed*
against an adversarial gold set it did **not** author — aliased calls, the
pattern hidden in a string or comment, clean lookalikes. Precision and recall
must both be 1.0.

- **Pass → ship** (labeled test-gated).
- **Pass the self-test but leak on the gold → abstain**, downgrade to advisory.
  That is the exact silent-leak case a one-stage gate would have shipped.

`cd compiler && npm run gate` demonstrates it live: a synthesized
`no-eslint-disable` rule passes its own self-test, Stage 2 catches it
false-flagging a prose mention, and it abstains.

## Related: vigiles

The hooks this tool emits for "never push to `main`" or "don't edit generated
files" are simple string/branch guards, and it ships them itself. The genuinely
*dangerous* shell surface — deciding whether an arbitrary command is `rm -rf`
in disguise — a `grep` can't safely answer (`git push 'orig''in' main`, env
indirection, aliases all slip through). For that narrow, high-stakes subset the
skill defers to **[vigiles](https://github.com/zernie/vigiles)**, a sibling
project that normalizes and reasons about the *command*, not the substring.
Same thesis ("prose isn't policy — compile it"), different surface. vigiles'
hook compilation is still experimental, so this is a pointer, not a runtime
dependency — everything above works without it.

## The reference compiler

`compiler/` is the runnable reference for the synthesis + gate:

```bash
cd compiler && npm install
npm run demo   # compile the sample corpus and run the emitted rules
npm run gate   # the two-stage trust gate, live
```

Key paths: `compiler/gold/` (the soundness gold set), `compiler/gold/SOUNDNESS.md`
(which synthesized checks are sound vs leaky), `skills/compile-rules/SKILL.md`
(the full pipeline — classify → reuse ladder → synthesize → gate → dry-run →
manifest).

> **Status: early (v0.1).** Installs and runs as a Claude Code plugin today.
> Rough edges expected — issues and PRs welcome.

## License

MIT — see [LICENSE](./LICENSE).
