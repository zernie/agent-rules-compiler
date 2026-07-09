---
name: compile-rules
description: >
  Compile natural-language project rules from a CLAUDE.md / AGENTS.md / .cursorrules into DETERMINISTIC
  enforcement. For each prose rule, score how soundly a check captures its intent, then route it: enable an
  existing off-the-shelf ESLint/Biome rule; synthesize a custom, test-gated ESLint rule for the mechanizable
  tail with no existing rule; generate a git/shell hook for the cases a linter can't see (push guards,
  protected files, dangerous commands); or declare the semantic residue as review-only. Runs ONCE at setup;
  output is deterministic lint config, custom rules, and hooks (no LLM at runtime). Use when a repo has
  agent-facing prose rules that aren't actually enforced.
---

# compile-rules — turn prose agent rules into enforced lint + hooks (one-time)

Design invariant: **the LLM does the authoring ONCE; the output is plain lint that runs in CI with no model
in the loop.** Prefer reuse over synthesis (existing rules are battle-tested; our own data shows naive
synthesis is leaky). Never ship a custom rule that fails its own test — abstain and declare it instead.

## Input
A path to `CLAUDE.md` / `AGENTS.md` / `.cursorrules` (or a repo root). Optionally the repo's existing lint
config, to detect rules that are declared in prose but `off`/absent (prose–policy divergence).

## Procedure

### 1. Extract atomic rules
Read the file; split into atomic, imperative rules. Drop non-rules (setup steps, prose about the project).
Quote each rule verbatim (keep qualifiers like "unless genuinely anything" — do not truncate).

### 2. Score feasibility (1-10), THEN route
For each rule, first score **how soundly a deterministic check can capture this rule's INTENT** (not just
"can I write any rule that touches related syntax" — a naive `extends` rule for "prefer composition" passes
its own test yet flags legitimate inheritance). Justify the score in one line. Rubric:

- **9-10** purely syntactic, existing rule or trivial AST (`no-console`, `no-debugger`, `no-var`).
- **7-8** crisp AST/selector, synthesizes cleanly (arbitrary naming, ban a construct/import, `no as any`).
- **6** mechanizable but needs config/heuristic/path-scope (architecture boundaries, complexity metrics).
- **≤5** the syntactic proxy misfires on intent (conditional clauses like "unless genuinely anything";
  "prefer composition"; "parse don't validate" true guarantee) or fully semantic ("self-documenting").

**Route by score:**
- **score > 5 → enforce.** Then pick the cheapest sound path:
  - **MAP** — an existing off-the-shelf rule enforces the intent. Consult the catalog
    (`catalog/rule-map.json`) as a menu; YOU decide the match by meaning, not keywords. Emit the config
    entry at the right severity. A single intent may MAP to a **combination** of rules (e.g. "prefer early
    returns over deep nesting" → `no-else-return` + `max-depth`), or to a **`files`-scoped override** (e.g.
    "domain must not import infra" → `no-restricted-imports` scoped to `src/domain/**`). **DIVERGENCE** (mark
    → enable, the one-line fix) applies ONLY when the repo already has a lint config that has the rule
    `off`/absent; greenfield (no config) = plain enable, don't fabricate a divergence. Two rules people try
    to synthesize actually MAP: `no eslint-disable` → `@eslint-community/eslint-comments` (`no-use`) +
    `linterOptions.noInlineConfig: true`; `no hardcoded secrets` → `eslint-plugin-no-secrets`.
  - **SYNTHESIZE** — no existing rule fits → write a custom ESLint rule (AST visitor) + an INDEPENDENT test
    set encoding the true intent. (Complex is fine: selector, arbitrary naming, and path-scoped rules via
    `context.filename` all synthesize; prefer MAP-with-config for architecture, e.g. `eslint-plugin-boundaries`.)
    **Document the rule's scope/limits in its header comment** — what it does NOT catch (e.g. an action-type
    rule that only fires near a `dispatch()` and misses constants declared elsewhere). Reflect that limit in
    the score.
- **score ≤ 5 → DECLARE** (do NOT synthesize). Mark as not-deterministically-enforceable: keep as prose /
  route to human review, or emit at most an **advisory `warn`** with a note "intent not statically decidable."
  For conditional rules, optionally MAP the base rule and flag "exceptions → review."

Prefer MAP > SYNTHESIZE > DECLARE. The score is a PRE-filter (don't waste synthesis on hopeless rules);
the gate in step 3 is the POST-check (a >5 rule can still fail the gate → downgrade to DECLARE).

### 3. Gate every synthesized rule (trust gate)
Run each synthesized rule against its own test set with ESLint `RuleTester`. **Pass → keep. Fail → do NOT
ship it; move the rule to DECLARE** with a note ("not soundly synthesizable"). Never present a custom rule
as sound without this. Custom rules are labeled "advisory, test-gated," not "verified."

### 4. Emit output (one reviewable change)
- **Dependency list**: any plugins the MAP entries require (`eslint-plugin-no-secrets`,
  `@eslint-community/eslint-plugin-eslint-comments`, `typescript-eslint`, …) so the config actually runs —
  a config referencing an uninstalled plugin is not enforcement.
- **`eslint.config` snippet**: existing rules to enable (MAP) + registration of the custom plugin.
- **`rules/<slug>.js`** + **`rules/<slug>.test.js`** for each kept SYNTHESIZE rule.
- **Report table**: `rule → bucket → action` (enable X / custom rule Y / declare Z), flagging DIVERGENCE
  rows (prose says it, config had it off/absent).
- Present it as a single PR/diff for human review — human review replaces any pretense of a sound compiler.

## Guardrails
- Reuse first; synthesize only the residue; never delete/ignore the qualifier in a rule's text.
- No runtime LLM. No custom rule ships without passing its own test.
- Don't claim soundness; report what maps, what's synthesized (advisory), what's declared.
- If a "rule" is really a scoped/conditional policy, say so rather than over-enforcing.

## Output contract (for a CLI wrapper later)
JSON: `[{ rule, verbatim, bucket: "map"|"synthesize"|"declare", existing_rule?, config?, custom_files?,
gate_passed?, divergence?: {repo_status} }]` + the assembled `eslint.config` snippet.
