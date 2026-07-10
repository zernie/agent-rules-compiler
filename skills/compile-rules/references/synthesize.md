# Synthesize — write a SOUND custom ESLint rule (only for the residue)

You reach here only when the reuse ladder (`reuse.md`) had nothing: no stock rule maps, no meta-rule
selector expresses the intent, no catalog plugin fits. Synthesis is the **most leak-prone** bucket — the
measured 84–96% of LLM-written checkers pass their author's test and then miss a real violation or
false-alarm on clean code. So: build from the template, resolve through **scope not text**, and never
ship without the independent gate (`gate.md`).

Backend: **`@typescript-eslint/utils` `ESLintUtils.RuleCreator`** — typed `meta`/`messages`/`options`,
works for plain JS too (the TS parser is a superset), and gives you `ASTUtils` (scope helpers) and
`getParserServices` (type info) when you need them. Templates: `templates/rule.ts.tmpl` +
`templates/rule.test.ts.tmpl`. Wire it in with `scripts/scaffold-local-plugin.mjs`.

---

## Anatomy of a RuleCreator rule

```ts
import { ESLintUtils, ASTUtils, type TSESTree } from "@typescript-eslint/utils";
const createRule = ESLintUtils.RuleCreator((name) => `https://repo/rules/${name}.md`);

export default createRule<[], "msgId">({
  name: "my-rule",
  meta: {
    type: "problem",              // problem (bug) | suggestion (style/intent) | layout (formatting)
    docs: { description: "…" },   // one line; shows in editors
    schema: [],                   // JSON-Schema for options; [] = no options. A wrong schema is a
                                  //   silent leak — options you read but don't declare are dropped.
    messages: { msgId: "…{{ x }}…" }, // named messages; interpolate with report({ data:{ x } })
    // fixable: "code",           // ONLY if create() also produces a fix; else omit
  },
  defaultOptions: [],
  create(context) {
    return { /* AST selector visitors */ };
  },
});
```

`create` returns a **visitor map** keyed by [esquery](https://astexplorer.net) selectors (same language as
`no-restricted-syntax`). Report with `context.report({ node, messageId, data })`. Read source/scope from
`context.sourceCode` (ESLint 9; `context.getSourceCode()` on 8).

### Selector vs. code — prefer the shape

Match the **node shape**, not identifier text. `CallExpression > MemberExpression.callee` fires on any
`x.y()` call and hands you the `MemberExpression`; you then inspect `.object` / `.property` as AST, which
dodges the string/comment false-positive for free (a string is a `Literal`, never a `MemberExpression`).

### Syntactic vs. TYPE-AWARE — pick the cheapest that is sound

| Intent | Approach |
|---|---|
| ban a construct / call / import / keyword shape | **syntactic** — selectors + scope. Default. |
| something about the **type** (floating Promise, `any` reaching a sink, this-is-really-a-`Foo`) | **type-aware** — `getParserServices` |

```ts
// type-aware: needs parserOptions.project (a real tsconfig) and is ~10x slower
const services = ESLintUtils.getParserServices(context);
const checker = services.program.getTypeChecker();
const type = checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
```

Don't pay for type info when a selector + scope already expresses the ban soundly — most CLAUDE.md rules
are syntactic. Reach for the checker only when the intent literally can't be seen in the syntax.

---

## Soundness CHECKLIST — walk EVERY taxonomy failure before you ship

For each, the naive text/name approach LEAKS; the AST/scope approach holds. All rows below were executed
against ESLint 9.39 `RuleTester` + `@eslint-community/eslint-utils` (see the verified run at the bottom).

### 1. name-based miss — resolve through SCOPE, not the identifier string
Prose: "never use `console`". The whole trap.

```ts
// ✗ WRONG — matches the text "console"; leaks on an alias, false-hits a shadow
"MemberExpression[object.name='console']"(n) { context.report(...); }
//   MISS:  const c = console; c.log(x)      → object.name is "c", never fires
//   MISS:  window.console.log(x)            → object is a MemberExpression, not name='console'
//   FALSE: const console = pino(); console.info(x)  → local shadow, still fires

// ✓ RIGHT — match the call shape, then ask scope what `object` REFERS to
"CallExpression > MemberExpression.callee"(node) {
  if (node.object.type !== "Identifier") return;   // handle window.console.* explicitly if needed
  if (refersToGlobal(sourceCode.getScope(node), node.object)) context.report({ node, ... });
}
// refersToGlobal follows one alias hop (const c = console) via ASTUtils.findVariable,
// and returns false when the name is a LOCAL (defs.length>0 of another shape) => shadow-safe.
```
`ASTUtils.findVariable(scope, name)` returns the resolved `Variable` or `null`. `null` / `defs.length===0`
⇒ it's the real global; a `VariableDeclarator` def with an `Identifier` init ⇒ chase the alias.

### 2. string / comment false-positive — you get this FREE from AST
A `Literal`/`TemplateElement` is not a `CallExpression`; a comment isn't a node at all. Because the RIGHT
selector matches `MemberExpression`, `"console.log(x)"` in a string and `// console.log` never fire. The
only way to reintroduce this bug is to `sourceCode.getText()`-scan — don't.

### 3. namespaced / aliased / renamed imports — resolve the binding, don't text-match the specifier
Prose: "don't call `lodash.merge`". Imports rename freely: `import _ from "lodash"`,
`import { merge as m }`, `import * as ns from "lodash"`.

```ts
// ✗ WRONG: CallExpression[callee.name='merge']  → misses `_.merge`, `ns.merge`, aliased `m()`
// ✓ RIGHT: track the import binding.
ImportDeclaration(node) {
  if (node.source.value !== "lodash") return;
  for (const s of node.specifiers) importedLocals.add(s.local.name); // records `_`, `m`, `ns`
}
CallExpression(node) { /* resolve callee's root identifier, check it's in importedLocals */ }
```
For a pure "never import X" ban, tier-(b) `no-restricted-imports` already handles rename/namespace —
synthesize only when you must inspect the *call site*, not just the import.

### 4. name-only secret coverage — never a keyword scan
Prose: "no hardcoded secrets". A rule that flags identifiers named `password`/`apiKey` misses
`const k = "AKIA...."` and false-alarms on `function setPassword(){}`. **Do not synthesize this.** Route to
`eslint-plugin-no-secrets` (entropy-based, in the catalog). If you must go custom, match string *literals*
by high-entropy/regex, not variable names — and gate hard.

### 5. self-suppression — a text-scan rule silences ITSELF
Prose: "no `eslint-disable`". A custom rule that greps source for `eslint-disable` can be turned off by
`/* eslint-disable my-no-disable */` — it disables its own reports. **Do not synthesize this either.** Use
`linterOptions.noInlineConfig: true` (config-level, unsuppressable) + `@eslint-community/eslint-comments`
`no-use` (see catalog/reuse). A lint rule cannot soundly police inline config from inside the lint pass.

### 6. proxy ≠ intent — refuse the metric that games
Prose: "keep functions simple". A `complexity`/max-lines cap is a *proxy*: it's satisfied by extracting a
50-line body into a second 50-line helper. If the real intent isn't mechanizable as a shape, **DECLARE**
(`gate.md` residue) rather than ship a gameable number that reads as enforcement.

> Rules 4 & 5 have no sound custom form — the checklist's answer is *reuse or declare*, not "write it
> carefully". Synthesize only 1–3 (shape + scope + binding).

---

## After the rule: gate, then wire

1. **Author test** (`rule.test.ts.tmpl`) — seed `valid`/`invalid` from the taxonomy (alias, string,
   comment, shadow, namespace). Necessary, **not sufficient**.
2. **Independent gate** (`gate.md`, `scripts/gate.mjs`) — the prose-derived, implementation-blind gold set.
   The rule must score **P=R=1** or it downgrades to DECLARE with the failing counterexample recorded.
3. **Wire it** (`scripts/scaffold-local-plugin.mjs`) — creates the local plugin + prints the flat-config
   `plugins: { local }` snippet, so `local/<rule>` actually loads. `.ts` rules need `jiti`/`tsx` (the
   scaffold prints the exact note).
4. **Dry-run** (`dry-run.mjs`) against the real repo — zero hits on a rule CLAUDE.md complains about is a
   probable leak; flag it.

---

## Verified — the RIGHT approach, executed (ESLint 9.39 RuleTester)

The scope-aware `no-console` from checklist §1 (plain-object form == what RuleCreator compiles to), run
against the taxonomy mutations:

```
valid:   const s = "console.log(x)";                    // string  → no report ✓
         // console.log(x)                              // comment → no report ✓
         const console = { log(){} }; console.log(1);   // shadow  → no report ✓
         logger.log("hi");                              // other   → no report ✓
invalid: console.log(1);                                // direct  → reports ✓
         console.error("e");                            // direct  → reports ✓
         const c = console; c.log(1);                   // ALIAS   → reports ✓  (name-scan MISSES this)
=> RuleTester: all cases PASSED (4 valid, 3 invalid incl. alias hop)
```

The naive `MemberExpression[object.name='console']` selector, run on the same set, returns **0 hits** on
the alias case and **1 false hit** on the shadow case — the exact silent leak the gate exists to catch.

---

## Planned alternative backend — Semgrep (future version, not implemented)

A future compiler version may target **Semgrep** for the synthesize bucket instead of a TS rule:

- **YAML pattern**, language-agnostic — one `pattern: console.$METH(...)` covers JS/TS/Python/Go, so
  non-JS CLAUDE.md rules (currently DECLARE'd out of scope) become enforceable.
- **More auditable** — the pattern IS the spec; a reviewer reads 5 lines of YAML, not a visitor function.
  Metavariables (`$X`), `pattern-not`, and `metavariable-comparison` express alias/exception logic
  declaratively.
- **Trade-off** — coarser scope resolution than an ESLint scope-manager rule, and a separate binary in CI.
  It would slot in as a parallel backend behind the SAME gate (`gate.md`): a Semgrep rule is gated on the
  prose gold set identically before shipping.

Not built yet — noted so the synthesize step's IR (`{surface, target, exceptions, language}`) stays
backend-neutral. Today: TypeScript `RuleCreator` only.

---

### Sources
- [RuleCreator / custom rules](https://typescript-eslint.io/developers/custom-rules) — `@typescript-eslint/utils`
- [ASTUtils scope helpers](https://eslint-community.github.io/eslint-utils/api/scope-utils.html) — `findVariable`
- [esquery selectors](https://github.com/estools/esquery) · [AST Explorer](https://astexplorer.net)
- [Semgrep patterns](https://semgrep.dev/docs/writing-rules/pattern-syntax) — planned backend
