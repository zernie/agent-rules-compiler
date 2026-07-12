# Binding — does writing the rule down actually bind the agent?

Step 0 (`classify.md`) sorts rules by **surface**: can a linter/hook *see* this rule? That's necessary but
not sufficient. A rule can be perfectly lintable and still be **theater** — the model already does the right
thing with no rule at all — or it can be **vague** — it bends behavior in the right direction but never pins
a value. Binding is that second, orthogonal axis. Shipping a green check over a theater rule wastes the
user's trust; shipping a hard gate over a vague rule manufactures the exact proxy-gaming the article warns
about. So classify binding, and route on it.

## Where the numbers come from

`compiler/binding/priors.json` is a **measured evidence table**, not a guess: 348 fresh-agent runs
(sonnet + opus, deterministically scored, *no model grading another model*), each task rigged so the DEFAULT
output breaks the rule, with a placebo-CLAUDE.md causal control. Full write-up:
`zernie/zernie.github.com` → `writing/rule-adherence/FINDINGS.md`. Run `node compiler/binding.js` to classify
a corpus; `node compiler/binding.js --test` for the fixtures.

## The tiers

- **theater** — base violation ≤ 0.10: the model complies with the rule *absent*. The placebo control is the
  only thing that distinguishes this from real adherence — without it, a spotless record reads as "the rule
  works." Enforce it if a linter/hook can do so for free (insurance against a future model), but tell the
  user the prose line buys nothing and should be **deleted**. Example: `as any` — 0 violations either way.
- **pins-enforceable** — base ≥ 0.50, crisp: stating the rule flips a real default (yarn→npm, spread→assign).
  It holds on a strong model in a short file. This is the strongest case FOR the tool: the prose *does* work,
  but only under conditions real repos don't have, so convert it to a guarantee.
- **model-dependent** — the same prose is real on one model, theater on another (`no default export`: pins on
  the weaker model, theater on the stronger; `no AI co-author`: theater on one, and on the other the model
  *actively wants* to violate — it still attributed 2/3 of the time even with the rule stated alone). Never
  trust prose here; hard-enforce so it holds regardless of which model runs.
- **weak-temptation** — 0.10 < base < 0.50: the model mostly complies unprompted. Low stakes, but hook it
  anyway when the downside is severe (`never push to main`).
- **vague-proxy** — no crisp target, but a metric correlates: "decompose" ~6× the function count,
  "comment well" 0 → 8–23 comment lines. Emit the proxy as **`warn` only** (`status:"advisory"`). It bends
  the distribution; it never pins a value, and the proxy (function count, comment count) is gameable — so a
  hard gate would just be optimized against. Say so.
- **vague-declare** — no stable proxy ("keep it simple" on already-simple code barely moved). Declare as
  prose, labeled.
- **unknown** — no measured prior. Run the live probe on the target model (below), or mark it unmeasured.
  Do **not** guess a tier.

## The erosion flag

For crisp rules the table also records `buried` (violation rate with the rule sunk among 25 others). When
`buried > alone`, the rule **erodes under context load** — and it's the *weaker* model that forgets (opus
held every buried rule; sonnet snapped `no-todo`/`no-edit-generated` back to their defaults). Surface this:
it's the concrete reason "just write it in a longer CLAUDE.md" fails, and the argument for a gate that doesn't
care how long the file is.

## The live probe — measure theater on the user's own stack

`compiler/binding/probe.js` runs the same causal design live, so `theater` becomes a measurement on *their*
model, not ours. It's model-agnostic: inject `runAgent(prompt) -> Promise<string>` (wrap their CLI/API/SDK),
give it a `{ruleText, task, check}` spec (reuse the project's real deterministic checker for `check`), and it
returns `{base, present, rescue, tier, verdict}`. It never touches the network itself, so it's testable
offline (`node compiler/binding/probe.js --test`) and, like the rest of the compiler, runs at authoring time
only — never in CI.

## Honesty rules

- A theater rule is still enforced if it's free — but the report must say the prose is noise. Don't quietly
  ship it as if the rule were doing work.
- A vague rule ships at most as `warn`. Never as a gate, never as a green check. The proxy is a nudge; label
  it as one.
- `unknown` means unknown. Probe it or say "unmeasured" — never launder a guess into a tier.
