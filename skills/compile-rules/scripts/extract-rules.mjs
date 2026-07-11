#!/usr/bin/env node
// extract-rules.mjs — dump EVERY available ESLint rule for a target repo as JSON.
//
// The deterministic backbone of the reuse ladder: the LLM matches a prose rule
// ("never use console.log") against THIS inventory, never a guessed rule name.
//
// Loads the TARGET repo's own installed ESLint + every configured plugin, so the
// list reflects what that repo can actually enforce today. Handles flat config
// (eslint.config.{js,mjs,cjs,ts,…}) AND legacy (.eslintrc*). Monorepo: pass --cwd
// at the workspace package whose config/plugins you want.
//
// Output: JSON array of {ruleId, plugin, description, fixable, deprecated, category}.
//
// Usage:
//   node extract-rules.mjs [--cwd <dir>] [--config <path>] [--pretty]
//   node extract-rules.mjs --help
//
// Resolve deps from the TARGET repo (not this script's dir):
//   NODE_PATH=<repo>/node_modules node extract-rules.mjs --cwd <repo>
// (NODE_PATH is a fallback; the script resolves `eslint` from --cwd directly.)

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const args = { cwd: process.cwd(), config: null, pretty: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--pretty") args.pretty = true;
    else if (a === "--cwd") args.cwd = path.resolve(argv[++i] ?? ".");
    else if (a === "--config") args.config = path.resolve(argv[++i] ?? "");
    else if (a === "--help" || a === "-h") args.help = true;
    else die(`unknown arg: ${a} (try --help)`);
  }
  return args;
}

function die(msg, code = 1) {
  process.stderr.write(`extract-rules: ${msg}\n`);
  process.exit(code);
}
function warn(msg) {
  process.stderr.write(`extract-rules: warning: ${msg}\n`);
}

const HELP = `extract-rules.mjs — dump every available ESLint rule as JSON

  --cwd <dir>      target repo (or monorepo package) dir. default: cwd
  --config <path>  override config file (flat or legacy)
  --pretty         indent the JSON
  --help           this text

Output: [{ruleId, plugin, description, fixable, deprecated, category}]
  ruleId      e.g. "no-console", "@typescript-eslint/no-explicit-any"
  plugin      "eslint" for core, else the plugin namespace
  fixable     "code" | "whitespace" | null
  deprecated  boolean
  category    meta.docs.category, else meta.type (problem/suggestion/layout)
`;

// Resolve a module from the TARGET repo's node_modules (not ours).
function makeRequire(cwd) {
  // Anchor at a fake file inside cwd so node walks cwd/node_modules upward.
  return createRequire(path.join(cwd, "__extract_rules_anchor__.js"));
}

// Normalize one rule's meta into our flat entry shape.
function toEntry(ruleId, plugin, rule) {
  const meta = (rule && rule.meta) || {};
  const docs = meta.docs || {};
  return {
    ruleId,
    plugin,
    description: docs.description ?? null,
    fixable: meta.fixable ?? null,
    deprecated: !!meta.deprecated, // boolean | object(new format) -> boolean
    category: docs.category ?? meta.type ?? null,
  };
}

// Which config style is this repo using?
function detectConfigStyle(cwd, explicitConfig) {
  if (explicitConfig) {
    const base = path.basename(explicitConfig);
    if (/^eslint\.config\./.test(base)) return "flat";
    if (/^\.eslintrc/.test(base)) return "legacy";
  }
  const flatNames = [
    "eslint.config.js", "eslint.config.mjs", "eslint.config.cjs",
    "eslint.config.ts", "eslint.config.mts", "eslint.config.cts",
  ];
  const legacyNames = [
    ".eslintrc.js", ".eslintrc.cjs", ".eslintrc.mjs",
    ".eslintrc.json", ".eslintrc.yaml", ".eslintrc.yml", ".eslintrc",
  ];
  const hasFlat = flatNames.some((n) => fs.existsSync(path.join(cwd, n)));
  const hasLegacy = legacyNames.some((n) => fs.existsSync(path.join(cwd, n)));
  const envFlat = process.env.ESLINT_USE_FLAT_CONFIG;
  if (envFlat === "false") return hasLegacy ? "legacy" : "legacy";
  if (envFlat === "true") return "flat";
  if (hasFlat && hasLegacy) {
    warn("both flat and legacy config present; preferring flat (ESLint 9 default)");
    return "flat";
  }
  if (hasFlat) return "flat";
  if (hasLegacy) return "legacy";
  // No config file: ESLint 9 still runs core rules with zero-config (flat).
  warn("no ESLint config found; emitting core rules only (no plugins configured)");
  return "flat";
}

// Core rules ship with ESLint itself; enumerate them directly.
function collectCoreRules(req) {
  const out = [];
  let builtin;
  try {
    ({ builtinRules: builtin } = req("eslint/use-at-your-own-risk"));
  } catch {
    builtin = null;
  }
  if (!builtin) {
    // Fallback: eslintrc Linter still exposes getRules().
    const { Linter } = req("eslint");
    builtin = new Linter({ configType: "eslintrc" }).getRules();
  }
  for (const [ruleId, rule] of builtin) out.push(toEntry(ruleId, "eslint", rule));
  return out;
}

// Flat config: calculateConfigForFile() returns plugins as { ns: pluginObj }.
// A plugin may only apply to certain file globs, so probe several extensions
// and union what we see.
async function collectFlatPluginRules(req, cwd, explicitConfig) {
  const { ESLint } = req("eslint");
  const opts = { cwd };
  if (explicitConfig) opts.overrideConfigFile = explicitConfig;
  const eslint = new ESLint(opts);

  const probes = [
    "index.js", "index.jsx", "index.mjs", "index.cjs",
    "index.ts", "index.tsx", "index.mts", "index.cts", "index.vue",
  ];
  const seenPlugin = new Set(); // ns:rule
  const out = [];
  let anySucceeded = false;

  for (const name of probes) {
    let cfg;
    try {
      cfg = await eslint.calculateConfigForFile(path.join(cwd, name));
    } catch {
      continue; // ignored path / not matched — try next extension
    }
    anySucceeded = true;
    const plugins = (cfg && cfg.plugins) || {};
    for (const [ns, plugin] of Object.entries(plugins)) {
      if (ns === "@") continue; // core placeholder namespace, carries no rules here
      const rules = (plugin && plugin.rules) || {};
      for (const [name2, rule] of Object.entries(rules)) {
        const key = `${ns}/${name2}`;
        if (seenPlugin.has(key)) continue;
        seenPlugin.add(key);
        out.push(toEntry(key, ns, rule));
      }
    }
  }
  if (!anySucceeded) {
    warn("could not resolve flat config for any probe file; plugin rules may be missing");
  }
  return out;
}

// Legacy config: calculateConfigForFile() returns plugins as an array of NAMES.
// Resolve each to its eslint-plugin-* module and read .rules.
function pluginModuleName(name) {
  // "foo" -> "eslint-plugin-foo"
  // "@scope/bar" -> "@scope/eslint-plugin-bar"
  // "@scope" -> "@scope/eslint-plugin"
  if (name.startsWith("@")) {
    const slash = name.indexOf("/");
    if (slash === -1) return `${name}/eslint-plugin`;
    const scope = name.slice(0, slash);
    const rest = name.slice(slash + 1);
    return `${scope}/eslint-plugin-${rest}`;
  }
  return `eslint-plugin-${name}`;
}

async function collectLegacyPluginRules(req, cwd, explicitConfig) {
  const { LegacyESLint } = req("eslint/use-at-your-own-risk");
  const opts = { cwd };
  if (explicitConfig) opts.overrideConfigFile = explicitConfig;
  const eslint = new LegacyESLint(opts);

  let cfg;
  try {
    cfg = await eslint.calculateConfigForFile(path.join(cwd, "index.js"));
  } catch (e) {
    warn(`could not resolve legacy config: ${e.message}`);
    return [];
  }
  const names = Array.isArray(cfg.plugins) ? cfg.plugins : [];
  const out = [];
  const seen = new Set();
  for (const ns of names) {
    const modName = pluginModuleName(ns);
    let mod;
    try {
      mod = req(modName);
    } catch {
      warn(`plugin "${ns}" configured but ${modName} not resolvable from --cwd; skipping`);
      continue;
    }
    const rules = (mod && mod.rules) || {};
    for (const [name2, rule] of Object.entries(rules)) {
      const key = `${ns}/${name2}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(toEntry(key, ns, rule));
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(HELP);
    return;
  }
  if (!fs.existsSync(args.cwd)) die(`--cwd does not exist: ${args.cwd}`);

  const req = makeRequire(args.cwd);
  try {
    req.resolve("eslint");
  } catch {
    die(
      `cannot resolve "eslint" from ${args.cwd}. ` +
      `Run inside the target repo, or pass --cwd at a dir with node_modules/eslint installed.`
    );
  }

  const style = detectConfigStyle(args.cwd, args.config);

  const core = collectCoreRules(req);
  let pluginRules = [];
  try {
    pluginRules =
      style === "legacy"
        ? await collectLegacyPluginRules(req, args.cwd, args.config)
        : await collectFlatPluginRules(req, args.cwd, args.config);
  } catch (e) {
    warn(`plugin enumeration failed (${e.message}); returning core rules only`);
  }

  // Merge (plugin entries win on ruleId collision, which shouldn't happen for core).
  const byId = new Map();
  for (const e of core) byId.set(e.ruleId, e);
  for (const e of pluginRules) byId.set(e.ruleId, e);

  const rules = [...byId.values()].sort((a, b) => a.ruleId.localeCompare(b.ruleId));

  process.stdout.write(JSON.stringify(rules, null, args.pretty ? 2 : 0) + "\n");
}

main().catch((e) => die(e && e.stack ? e.stack : String(e)));
