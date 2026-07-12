# agent-rules-compiler

**A coding agent treats your CLAUDE.md rules as suggestions. This compiles them
into lint rules and hooks it can't ignore.**

Point it at an AGENTS.md or CLAUDE.md. Get one PR back: ESLint config, custom
rules, and git hooks that enforce what used to be just text. It runs **once** —
no model in your CI afterward.

> Why prose fails: [Prose Isn't Policy: Stop Writing CLAUDE.md Rules](https://zernie.com/blog/stop-writing-claude-md-rules)

## In three numbers

- **84%** of real agent-config rules are enforceable — people just leave them as
  ignorable text.
- **84–96%** of lint rules an LLM writes are silently wrong. This tool catches
  that and refuses to ship them.
- **$0** at runtime — the model runs once, at compile time. Your CI is plain
  ESLint and hooks.

## Try it

```bash
claude plugin marketplace add zernie/agent-rules-compiler
claude plugin install agent-rules-compiler
```

Then run the compile-rules command in a repo with an unenforced CLAUDE.md. You
get one reviewable PR — the ESLint changes, any custom rules with their tests,
the hooks, and a table of what got enforced and what couldn't.

## What each rule becomes

| Your rule | Becomes |
|---|---|
| "no `as any`" *(the model already never writes it)* | flagged **theater** — enforce as free insurance, but delete the prose; it binds nothing |
| "never import from legacy/", "no default export" | an existing ESLint rule, or a restricted-syntax rule configured |
| a code check with no off-the-shelf rule | a synthesized rule — **only if it survives the gate** |
| "never push to main", "test before commit" | a git or pre-tool hook the agent can't run past |
| "decompose", "comment well" *(vague, but a metric tracks it)* | a **warning**, not a gate — it bends behavior, never pins it |
| "single responsibility", "keep it simple" | left as prose — and **told to you**, not silently dropped |

The first and last rows are the point: it flags a rule the model already obeys
(so you stop shipping noise), and it reports what it can't enforce instead of
faking it.

## It won't ship a checker that lies

Ask an LLM to write a lint rule and it passes the test it wrote itself — then
waves through `window.console.log(...)` for a no-console rule, or flags the word
"eslint-disable" sitting inside a comment. **We measured it: 84–96% of
synthesized checkers silently leak.**

So nothing ships on its own word. Every synthesized rule is run against an
adversarial gold set it **didn't write** — aliased calls, the pattern hidden in
a string or comment, clean lookalikes. It must score perfect precision and
recall:

- **Passes → ships.**
- **Passes its own test but leaks on the gold → abstains**, downgraded to
  advisory. That's the exact silent failure a one-stage gate would have shipped.

## It knows which rules are worth enforcing

A checker that works is still worthless if the rule was theater — or if the
prose never bound the agent in the first place. So we measured *that* too: a
348-run experiment (deterministically scored, no model grading another) on what
writing a rule down actually does. The compiler now routes on it:

- **Theater.** Ban `as any` — and the model never wrote it anyway: **0
  violations with the rule and without it.** The compiler flags these. Enforce
  for free if it's cheap, but the CLAUDE.md line is noise; delete it. (Without a
  placebo control, that spotless record looks like the rule *working*.)
- **Pins, but erodes.** "yarn, not npm" flips a real default from
  always-violate to never — *on a strong model, in a short file.* Bury it among
  two dozen other rules and the weaker model slides back to its default. That's
  exactly why it needs a hard gate instead of a sentence.
- **Bends, doesn't pin.** "Comment well" took a function from **0 to somewhere
  between 8 and 23** comment lines. Real direction, no fixed value — so it ships
  as a *warning* (a nudge), never a green check.

Run `npm run binding` for the tier table, or point the live probe
(`compiler/binding/probe.js`, model-agnostic — you inject `runAgent`) at your
own model to measure theater on *your* stack instead of trusting ours. Full
method + data: [the companion write-up](https://zernie.com/blog/stop-writing-claude-md-rules).

## Dig in

The runnable reference is under compiler/: `npm run demo` compiles the sample
corpus and runs the emitted rules, `npm run gate` runs the two-stage trust gate
live (now annotated with each rule's binding tier), `npm run binding` prints the
binding classifier over a tier-spanning corpus, and `npm test` runs the binding
+ probe fixtures offline. Start with the soundness gold set in compiler/gold/
(SOUNDNESS.md lists what's sound vs leaky), the binding priors in
compiler/binding/priors.json (the measured evidence table), and the skill in
skills/compile-rules/ for the full pipeline: classify → reuse → synthesize →
gate → dry-run → manifest.

For dangerous-shell-command rules the output points you at a sibling project,
[vigiles](https://github.com/zernie/vigiles) — a suggestion, not a dependency.

> **Status: early (v0.1).** Installs and runs as a Claude Code plugin today.
> Issues and PRs welcome.

## License

MIT — see [LICENSE](./LICENSE).
