---
name: compile-rules
description: >
  Compile natural-language project rules from a CLAUDE.md / AGENTS.md / .cursorrules into DETERMINISTIC
  enforcement. For each prose rule, score how soundly a check captures its intent, then route it: enable an
  existing off-the-shelf ESLint/Biome rule; synthesize a custom, DOUBLE-gated ESLint rule for the mechanizable
  tail with no existing rule; generate a git/shell hook for the cases a linter can't see (push guards,
  protected files, dangerous commands); or declare the semantic residue as review-only. Runs ONCE at setup;
  output is deterministic lint config, custom rules, and hooks (no LLM at runtime). Use when a repo has
  agent-facing prose rules that aren't actually enforced.
---

# compile-rules — turn prose agent rules into enforced lint + hooks (one-time)

Design invariant: **the LLM authors ONCE; the output is plain lint that runs in CI with no model in the
loop.** Prefer reuse over synthesis, and never trust a synthesized checker on its own word.

## Why this skill is paranoid (the measured reason)

We measured what happens when you do the obvious thing and ask a model to "write a lint rule for this."
Across ~100 real rules mined from public `AGENTS.md`/`CLAUDE.md` files, an independent grader built an
adversarial gold set for each rule and *executed* the synthesized checker on it. **84% of curated-rule
checkers, and 96% of checkers for rules mined straight from real repos, silently leaked** — they passed the
test their own author wrote, then missed a real violation or false-alarmed on clean code. A checker that
under-enforces in silence is worse than none, because you stop looking at the green check.

So this skill does two things naive synthesis does not: it **routes to a battle-tested existing rule whenever
one exists**, and when it must synthesize, it **gates the checker against an INDEPENDENT adversarial test it
did not author** — and abstains if the checker can't pass it.

## Input
A path to `CLAUDE.md` / `AGENTS.md` / `.cursorrules` (or a repo root). Optionally the repo's existing lint
config, to detect rules that are declared in prose but `off`/absent (prose–policy divergence).

## Procedure

### 1. Extract atomic rules
Read the file; split into atomic, imperative rules. Drop non-rules (setup steps, prose about the project).
Quote each rule verbatim (keep qualifiers like "unless genuinely necessary" — do not truncate; a qualifier
usually means the rule is conditional, which changes its routing).

### 2. Score feasibility (1-10), THEN route
For each rule, first score **how soundly a deterministic check can capture this rule's INTENT** (not "can I
write any rule that touches related syntax" — a naive `extends` rule for "prefer composition" passes its own
test yet flags legitimate inheritance). Justify the score in one line. Rubric:

- **9-10** purely syntactic, existing rule or trivial AST (`no-console`, `no-debugger`, `no-var`).
- **7-8** crisp AST/selector, synthesizes cleanly (arbitrary naming, ban a construct/import, `no as any`).
- **6** mechanizable but needs config/heuristic/path-scope (architecture boundaries, complexity metrics,
  "never import from `__legacy__`" → a path-scoped `no-restricted-imports`).
- **≤5** the syntactic proxy misfires on intent (conditional clauses like "unless genuinely necessary";
  "prefer composition"; "parse don't validate" true guarantee) or fully semantic ("self-documenting",
  "avoid comments unless complex", "use Bun APIs when possible").

**Route by score:**
- **score > 5 → enforce.** Pick the cheapest sound path:
  - **MAP** — an existing off-the-shelf rule enforces the intent. Consult the catalog
    (`catalog/rule-map.json`) as a menu; YOU decide the match by meaning, not keywords. Emit the config entry
    at the right severity. A single intent may MAP to a **combination** (e.g. "prefer early returns over deep
    nesting" → `no-else-return` + `max-depth`), or a **`files`-scoped override** (e.g. "domain must not import
    infra" → `no-restricted-imports` scoped to `src/domain/**`; "never import from `__legacy__`" →
    `no-restricted-imports` with the path pattern). **DIVERGENCE** (mark → enable) applies ONLY when the repo
    already has a config with the rule `off`/absent; greenfield = plain enable. Two rules people try to
    synthesize actually MAP: `no eslint-disable` → `@eslint-community/eslint-comments` (`no-use`) +
    `linterOptions.noInlineConfig: true`; `no hardcoded secrets` → `eslint-plugin-no-secrets`.
  - **SYNTHESIZE** — no existing rule fits → write a custom ESLint rule (AST visitor) + an INDEPENDENT test
    set encoding the true intent, then gate it (step 3). Read the **failure taxonomy below before writing** —
    it is the list of ways naive synthesis leaks. **Document the rule's scope/limits in its header comment.**
- **score ≤ 5 → DECLARE** (do NOT synthesize). Mark as not-deterministically-enforceable: keep as prose /
  route to human review, or emit at most an **advisory `warn`** with a note "intent not statically decidable."
  Faking a check for a semantic rule is the single most common way naive synthesis lies — a `check()` that
  runs green over "avoid comments unless complex" is worse than honestly declaring it un-checkable.

Prefer MAP > SYNTHESIZE > DECLARE. Score is the PRE-filter; the gate in step 3 is the POST-check (a >5 rule
that fails its independent gold → downgrade to DECLARE).

### 3. Double-gate every synthesized rule (the trust gate)
A synthesized checker must pass **two** tests, not one:

1. **Author self-test** — the `valid`/`invalid` cases the synthesizing pass wrote (ESLint `RuleTester`).
2. **INDEPENDENT adversarial gold** — a gold set built *separately* from the rule's true intent, seeded with
   the failure taxonomy below (the pattern in a string/comment, an aliased/namespaced form, a lookalike
   identifier that is clean, the real violation in an odd position). The checker did NOT author these.

**Pass BOTH → keep (label "test-gated"). Pass self-test but FAIL the independent gold → this is the exact
silent-leak case; do NOT ship it. Move to DECLARE** ("not soundly synthesizable"). Never present a custom rule
as sound on the strength of its own self-test alone — that is what 84% of naive checkers did before leaking.
See `compiler/gold/SOUNDNESS.md`; run `npm run gate` for the reference implementation.

### The failure taxonomy — how naive synthesis leaks (guard each when you SYNTHESIZE)
- **Name-based miss.** Matching `console.log(` misses `const c = console; c.log(x)` and `window.console.log`.
  Walk the AST for the call/member shape, not the identifier text.
- **String/comment false-positive.** A text scan flags the banned pattern inside a string literal, comment,
  or JSDoc `@example`. Parse; only report real nodes.
- **Namespaced/aliased form.** `import { foo as bar }`, `import * as X`, re-bound calls. Resolve the binding.
- **Name-only coverage.** "No hardcoded secrets" keyed on `password` misses `apiKey`/`token`; prefer entropy
  or a maintained list (`eslint-plugin-no-secrets`) over one magic word.
- **Self-suppression.** A text-scan "no `eslint-disable`" rule is silenced by a block `/* eslint-disable */`
  like every other rule. This is a CONFIG concern (`linterOptions.noInlineConfig`), not a lint rule.
- **Proxy ≠ intent.** A complexity cap is a proxy for "readable"; the agent games the counter with
  `handleThingPart2()`. Gate the escape hatch (`eslint-comments/no-use`) or the rule is decoration.

### 4. Emit output (one reviewable change)
- **Dependency list**: any plugins the MAP entries require (`eslint-plugin-no-secrets`,
  `@eslint-community/eslint-plugin-eslint-comments`, `typescript-eslint`, …) so the config actually runs.
- **`eslint.config` snippet**: existing rules to enable (MAP) + registration of the custom plugin.
- **`rules/<slug>.js`** + **`rules/<slug>.test.js`** (self-test) + **`rules/<slug>.gold.json`** (the
  independent gold) for each kept SYNTHESIZE rule.
- **Report table**: `rule → bucket → action → gate` (enable X / custom rule Y [gate: self+gold] / declare Z),
  flagging DIVERGENCE rows and any rule that was downgraded SYNTHESIZE→DECLARE because it failed the gold.
- Present it as a single PR/diff for human review — human review replaces any pretense of a sound compiler.

## Guardrails
- Reuse first; synthesize only the residue; never delete/ignore a rule's qualifier.
- No runtime LLM. No custom rule ships without passing BOTH gates.
- Don't claim soundness; report what maps, what's synthesized (test-gated, advisory), what's declared.
- If a "rule" is really a scoped/conditional policy, say so rather than over-enforcing.

## Output contract (for a CLI wrapper later)
JSON: `[{ rule, verbatim, bucket: "map"|"synthesize"|"declare", existing_rule?, config?, custom_files?,
gate: { self_test: bool, independent_gold: bool }, divergence?: {repo_status} }]` + the assembled
`eslint.config` snippet.
