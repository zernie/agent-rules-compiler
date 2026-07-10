# Gate — execute every artifact against an independent gold set; ship only P=R=1

Ask an LLM to "write a lint rule" and **84–96%** of the checkers SILENTLY LEAK: they pass the test their
own author wrote, then miss a real violation or false-alarm on clean code. The gate is the defense. It
runs on **every** artifact — MAPPED stock rules, CONFIGURED meta-rules, and SYNTHESIZED rules alike — and
it either **keeps** (P=R=1) or **abstains with the counterexample**.

Tool: `scripts/gate.mjs` (also importable: `import { gate } from "./gate.mjs"`).

## The procedure

### 1. Prose-FIRST gold (author blind, so it can't be contaminated)
Write the gold set from the **rule text alone**, BEFORE you pick or write the enforcement. If you author
the gold after seeing the selector, you'll unconsciously match its blind spots — that's exactly how the
84–96% pass their own tests. Gold is `[{code, label:"violating"|"compliant", note}]`, **3–5 violating +
3–5 compliant**.

```json
// rule: "Never use console.log; use the project logger."   (written from the SENTENCE, not a selector)
[
  { "code": "console.log('x')",           "label": "violating", "note": "real call" },
  { "code": "console.log(a, b)",           "label": "violating", "note": "multi-arg" },
  { "code": "console.error('x')",          "label": "compliant", "note": "different method — allowed" },
  { "code": "logger.log('x')",             "label": "compliant", "note": "not console" }
]
```

### 2. Mutation expansion — these mutations ARE the leak classes
For each **violating** case, add its mutated forms; for each mutation, add the **clean lookalike** that a
naive checker confuses it with. This is not padding — each row below is a documented failure mode:

| Mutation of the violation | The clean lookalike it gets confused with |
|---|---|
| alias the import / the object (`const c = console; c.log(x)`) | an unrelated local named `console`/`c` |
| namespace the call (`window.console.log`, `ns.foo()`) | — |
| rename on import (`import {log as l} from …; l()`) | a local `l` |
| move the text into a **string** (`const s = 'console.log(1)'`) | *(this string must be `compliant`)* |
| move the text into a **comment** (`// console.log(1)`) | *(this comment must be `compliant`)* |
| identifier lookalike (`const consoleLog = 1`) | *(compliant)* |

The string/comment/lookalike rows are the ones that catch text-scan synthesis; the alias/namespace/rename
rows are the ones that catch name-based `no-restricted-*` selectors.

### 3. Gate EVERY bucket (not just synthesized)
```bash
NODE_PATH=<repo>/node_modules node scripts/gate.mjs \
    --artifact artifact.json --gold gold.json --cwd <repo>
```
Artifact shapes (all gated identically):
```json
{ "type":"config", "ruleId":"no-console", "options":["error",{"allow":["warn","error"]}] }          // MAPPED
{ "type":"config", "ruleId":"no-restricted-syntax", "options":["error",{"selector":"…","message":"…"}] } // CONFIGURED
{ "type":"config", "ruleId":"@typescript-eslint/no-explicit-any" }                                   // plugin auto-resolved from --cwd
{ "type":"rule-module", "modulePath":"./generated/x.js", "slug":"x" }                                 // SYNTHESIZED -> arc/x
```
A CONFIGURED meta-rule is *not* trusted just because the underlying rule is battle-tested — **the LLM wrote
the selector**, and a typo'd selector matches nothing forever. It gets the same gate.

The gate builds its own flat config and runs the artifact through the ESLint `Linter` API
(`@typescript-eslint/parser` attached automatically when installed, so `TS*` selectors resolve). It does
not read the repo's own eslint config, so **flat vs legacy in the target repo is irrelevant** to gating —
only `node_modules` (deps + plugins) is resolved from `--cwd`.

### 4. Verdicts
| status | meaning | exit | action |
|---|---|---|---|
| **keep** | P=1, R=1, ≥1 true positive | 0 | ship the artifact at severity |
| **abstain-gold** | leaked (FN or FP) — a counterexample is returned | 1 | **DECLARE-with-counterexample** (below) |
| **crash** | rule threw / build failed / empty gold | 3 | fix or declare; never ship a crashing rule |

### 5. Abstain → DECLARE-with-counterexample
An abstain is **not** a silent drop. Record in `rules.lock.json`: the prose line, the artifact you tried,
`status: "declare"`, and the **exact failing counterexample** the gate returned. That row is the receipt —
it proves the rule was tested and names the leak, so a re-run doesn't re-attempt the same broken form.

```
$ … gate.mjs --artifact naive-textscan.json --gold gold.json
  verdict : ABSTAIN ✗ (leaked)
  scores  : tp=3 fp=2 fn=0 tn=2  P=0.60 R=1.00
  counterexample [FALSE_POSITIVE] (compliant): "const s = 'console.log(1)'"  // text inside a STRING
  -> DECLARE this rule as prose and record this counterexample; do not ship the leaky enforcement.
```

### 6. Partial coverage is shippable — IFF the known-miss class is documented
A CONFIGURED selector that catches `console.log(x)` but not the aliased `const c=console; c.log(x)` can
still ship **if** you split the gold: keep the covered cases, and move the alias case to a documented
`knownMiss` list in the manifest (do **not** silently delete it from the gold). Rule of thumb:
- gold has the alias case as `violating` and the artifact misses it → **abstain** (fix or declare).
- you consciously scope down (drop the alias case from the shipped gold, log it as `knownMiss` with the
  counterexample) → **keep**, honestly partial. The escalation path (a scope-aware synthesized rule) is in
  `synthesize.md`.

The dishonest move the finding punishes: shrinking the gold until it's green. The honest move: name what
you don't cover.

## After the gate: dry-run
Gate proves soundness on 6–10 cases; `dry-run.mjs` proves behavior at repo scale and catches the two
signals a tiny gold can't — **many hits** (baseline error-on-new) and **zero hits on an expected-fire rule**
(probable silent leak). Every kept artifact goes through it before it lands. See `scripts/dry-run.mjs`.
