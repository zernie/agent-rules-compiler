// Assembled output of claude-md-lint over skill/dogfood-sonnet/CLAUDE.md.
// Flat config (ESLint 9). MAP rules are off-the-shelf; the `rc` plugin registers the
// one SYNTHESIZE rule that passed its trust gate (R4, redux-action-type-case).
//
// NOTE ON MISSING PLUGINS: this prototype's node_modules only has eslint +
// @typescript-eslint/parser installed. Two MAP entries below (no-secrets,
// eslint-comments) reference plugins that are NOT installed here; per the skill,
// that is still the correct MAP config to emit (repo owner adds the devDependency —
// a one-line fix), we just can't flip them on and lint-run in THIS sandbox.
const tsParser = require("@typescript-eslint/parser");
const reduxActionTypeCase = require("./rules/redux-action-type-case");
// This sandbox only has @typescript-eslint/parser installed, not the rules plugin
// (@typescript-eslint/eslint-plugin). Load it defensively so this config file is still
// requireable/verifiable here; a real repo adding this MAP entry would have it in package.json.
let tsPlugin = null;
try { tsPlugin = require("@typescript-eslint/eslint-plugin"); } catch (e) { /* not installed in this sandbox */ }

module.exports = [
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: "module"
    },
    plugins: {
      ...(tsPlugin ? { "@typescript-eslint": tsPlugin } : {}),
      rc: { rules: { "redux-action-type-case": reduxActionTypeCase } }
      // "@eslint-community/eslint-comments": require("@eslint-community/eslint-plugin-eslint-comments"),
      // "no-secrets": require("eslint-plugin-no-secrets"),
    },
    linterOptions: {
      // R3 "no // eslint-disable": belt-and-suspenders with eslint-comments/no-use below.
      noInlineConfig: true
    },
    rules: {
      // R1: use shared logger, never console.* directly -> MAP core:no-console
      "no-console": "error",

      // R2: avoid `any`, use `unknown`/precise type -> MAP ts:no-explicit-any
      "@typescript-eslint/no-explicit-any": "error",

      // R3: no inline eslint-disable -> MAP eslint-comments/no-use (+ noInlineConfig above
      // as a second, independent enforcement path). Requires @eslint-community/eslint-plugin-eslint-comments.
      // "@eslint-community/eslint-comments/no-use": "error",

      // R6: never commit secrets/hardcoded API keys -> MAP eslint-plugin-no-secrets
      // Requires eslint-plugin-no-secrets (not installed in this sandbox).
      // "no-secrets/no-secrets": "error",

      // R8: prefer early returns over deep nesting -> MAP two core rules together
      // (no-else-return kills the "return; } else {" nesting pattern directly;
      // max-depth caps residual nesting depth as a structural backstop).
      "no-else-return": ["error", { allowElseIf: false }],
      "max-depth": ["error", 3],

      // R4: SYNTHESIZE, gate-passed -> custom rc/ rule (see rules/redux-action-type-case.js)
      "rc/redux-action-type-case": "error"
    }
  },
  {
    // R5: src/domain/** must not import from src/infra/** -> MAP core:no-restricted-imports,
    // scoped via a flat-config `files` override (path-scoped, per skill rubric's own
    // "architecture boundaries" example). No extra plugin required.
    files: ["src/domain/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/infra/**", "*/infra/*", "src/infra/**"],
              message: "src/domain/** must not import from src/infra/** (domain must not depend on infra)."
            }
          ]
        }
      ]
    }
  }
  // R7 "keep components small and single-responsibility" -> DECLARE, no rule emitted.
  // See report: semantic, not a syntactic proxy target (catalog: semantic_no_existing).
];
