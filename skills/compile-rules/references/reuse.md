# Reuse ladder — prefer configuring a battle-tested rule over synthesizing one

For any rule the classifier routed to the **ast** or **imports** surface, walk this ladder top-down and
STOP at the first tier that fits. Synthesis (`synthesize.md`) is only for what falls off the bottom.

| Tier | What | Trust | When |
|---|---|---|---|
| **(a) MAP** | a rule already installed/available enforces the intent as-is | battle-tested, ship at severity | an off-the-shelf rule's *intent* matches |
| **(b) CONFIGURE a meta-rule** | `no-restricted-{syntax,imports,globals,properties}`, `import/no-restricted-paths`, `boundaries` | **LLM-authored → MUST gate** | ~50%+ of code rules: "ban X / never import Y / no Z construct" |
| **(c) INSTALL a plugin** | pull a plugin from `catalog.json`, enable its rule | battle-tested | intent = a known plugin's domain (see catalog) |

> Tier (b) is the workhorse. A meta-rule is a real, maintained ESLint rule (no custom code), but the
> **selector/glob is written by the LLM** — a typo'd selector matches nothing forever and leaks silently.
> **Every tier-(b) config MUST go through the gate** (`gate.md`): build the prose-derived gold set and
> confirm the selector scores **≥1 hit on a known violation AND 0 on the clean set** before shipping.
> All selectors/configs in this cookbook were executed against ESLint 9.39 — reuse them verbatim.

---

## Tier (a) — direct MAP

The intent is exactly what a stock rule does. Emit the config entry, done. Examples:

| Prose | Rule (severity) |
|---|---|
| "never use `console.log`" | `no-console: error` (or `["error",{allow:["warn","error"]}]`) |
| "no `debugger`" | `no-debugger: error` |
| "no `var`" | `no-var: error` |
| "no `as any`" (TS) | `@typescript-eslint/no-explicit-any: error` |
| "no non-null `!`" (TS) | `@typescript-eslint/no-non-null-assertion: error` |
| "no unused vars" | `@typescript-eslint/no-unused-vars: error` |
| "no `eslint-disable`" | `eslint-comments/no-use` + `linterOptions.noInlineConfig:true` (see `catalog.json` eslint-comments; a lint rule alone self-suppresses) |
| "no hardcoded secrets" | install `eslint-plugin-no-secrets` (catalog) — never a `password` keyword scan |

If the repo already has the rule set `off`/absent while the prose demands it → this is **DIVERGENCE**;
flip it on and flag the row. Greenfield → plain enable.

---

## Tier (b) — CONFIGURE a meta-rule (the cookbook)

Turn one prose ban into a config entry. Pick the meta-rule by *what* is banned:

- ban a **syntax/AST shape** (a call, a construct, a keyword) → **`no-restricted-syntax`** (esquery)
- ban a **module / import path** → **`no-restricted-imports`** (paths + patterns) or **`import/no-restricted-paths`** (directional, layer→layer)
- ban a **global identifier** → **`no-restricted-globals`**
- ban a **property access** (`obj.method`) → **`no-restricted-properties`**
- enforce **architecture layers** (element A may not import element B) → **`boundaries`** (catalog)

### b1. `no-restricted-syntax` — ban an AST shape via esquery

Write an [esquery](https://github.com/estools/esquery) selector matching the **node shape**, not the source
text — that dodges the string/comment false-positive and (partly) the name-based miss. All verified ≥1 on
violations / 0 on clean:

```jsonc
// "never JSON.parse — use a safe parser"
["error", { "selector": "CallExpression[callee.object.name='JSON'][callee.property.name='parse']",
            "message": "Use safeParse(), not JSON.parse (throws on bad input)." }]

// "no default exports" — enforce named exports
["error", { "selector": "ExportDefaultDeclaration", "message": "Use a named export." }]

// "no focused tests" (describe.only / it.only / test.only)
["error", { "selector": "MemberExpression[object.name=/^(describe|it|test)$/][property.name='only']",
            "message": "Remove .only before committing." }]

// "no new Date() for the clock" — inject a clock instead
["error", { "selector": "NewExpression[callee.name='Date'][arguments.length=0]",
            "message": "Inject a clock; new Date() is non-deterministic." }]

// "no sequential awaits in a loop" (await inside for-of)
["error", { "selector": "ForOfStatement AwaitExpression",
            "message": "Batch with Promise.all instead of awaiting in a loop." }]

// TS: "no `x as any`"  (needs @typescript-eslint/parser)
["error", { "selector": "TSAsExpression > TSAnyKeyword.typeAnnotation",
            "message": "Do not cast to any." }]

// TS: "no non-null assertion `x!`"  (needs the TS parser)
["error", { "selector": "TSNonNullExpression", "message": "Handle null; don't assert it away." }]
```

Selector building blocks: `Type[attr='v']` exact attr · `[name=/regex/]` regex · `A B` descendant ·
`A > B` direct child · `:not(...)`, `:has(...)` · `[arguments.length=0]` numeric. Read node types from
[AST Explorer](https://astexplorer.net) (espree for JS, `@typescript-eslint/parser` for `TS*` nodes).

**Known limit (name-based miss):** `MemberExpression[object.name='console']` catches `console.log(x)` but
NOT `const c = console; c.log(x)` (verified: 0 hits) or `window.console.log`. If the rule must survive
aliasing → escalate to a scope-aware synthesized rule (`synthesize.md`) and record the miss class.

### b2. `no-restricted-imports` — ban a module or import path

Two knobs: `paths` (exact module id) and `patterns` (globs). All verified:

```jsonc
// "don't import lodash — use lodash-es / native"   (exact id; lodash/fp NOT matched)
["error", { "paths": [{ "name": "lodash", "message": "Use lodash-es or a native equivalent." }] }]

// "never import from legacy/"   (path glob; matches ../legacy/util AND @app/legacy)
["error", { "patterns": [{ "group": ["**/legacy/**", "**/legacy"], "message": "legacy/ is frozen." }] }]

// "allow the module but ban one export"   (react useLayoutEffect only)
["error", { "paths": [{ "name": "react", "importNames": ["useLayoutEffect"],
                        "message": "SSR-unsafe; use useEffect." }] }]
```

Scope a ban to one layer with a flat-config `files` override — this is how "domain must not import infra"
maps without a plugin:

```js
// eslint.config.js (flat)
export default [
  { files: ["src/domain/**"], rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["**/infra/**", "**/db/**"], message: "Domain layer must stay infra-free." }]}]}},
];
```

For **directional** layering (ui→domain→infra, one-way) prefer `import/no-restricted-paths` (needs
`eslint-plugin-import`, catalog) — it expresses `from`→`target` zones, which a flat glob can't:

```jsonc
// import/no-restricted-paths
["error", { "zones": [
  { "target": "./src/domain", "from": "./src/infra",
    "message": "domain must not import infra (dependency inversion)." }]}]
```

### b3. `no-restricted-globals` — ban a bare global

```jsonc
// "don't use the implicit `event` global" + "no fdescribe"
["error", { "name": "event", "message": "Use the handler's event param." }, "fdescribe"]
```
Verified: flags `event.preventDefault()` and `fdescribe(...)`, and is **0 on a shadowed local**
`const event = 1` (scope-aware — a plain text scan is not).

### b4. `no-restricted-properties` — ban a specific `obj.prop`

```jsonc
// "no it.only" and "no process.exit in app code"
["error", { "object": "it", "property": "only", "message": "Remove focused test." },
          { "object": "process", "property": "exit", "message": "Throw; let the runner exit." }]
```
Verified ≥1 on `it.only()` / `process.exit(1)`, 0 on `it.each()`. Same name-based limit as b1 — an
aliased `const p = process; p.exit()` slips it.

### Tier (b) checklist (do not skip)
1. Pick the meta-rule by *what's banned* (above).
2. Write the selector/glob; note the parser if it's a `TS*` node.
3. **GATE** (`gate.md`): ≥1 hit on every gold violation, 0 on every clean sample, incl. the mutation
   set (aliased import, name in a string/comment, namespaced call). A selector that hits 0 violations is
   the silent-leak case → **downgrade to DECLARE with the failing counterexample**, do not ship.
4. **DRY-RUN** (`dry-run.mjs`) against the real repo; sample hits for triage.

---

## Tier (c) — INSTALL a plugin from the catalog

Intent falls in a known plugin's domain (a11y, security, promises, node, tests, tailwind, drizzle, import
hygiene, sorting, regexp safety…). Look it up in **`catalog.json`** — do NOT re-research:

1. Match `domain` / `whenToUse` to the prose.
2. Take `npm` + `pinnedVersion` for the dependency list; add to install set.
3. Enable the specific `keyRules[]` entry that fits (not the whole `recommended` unless asked).
4. Read `knownFalsePositives` — some (e.g. `security`) are noisy; ship at `warn` or scope with `files`.
5. Register in flat config (all catalog entries are `eslint9FlatConfig: true`); still **gate** the chosen
   rule against the prose gold set — an off-the-shelf rule can still be the wrong *intent* match.

Catalog is data, looked up per-run, never re-interpreted from memory. If nothing in the catalog fits and
no meta-rule expresses the intent → fall through to `synthesize.md`.
