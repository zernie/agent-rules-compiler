#!/usr/bin/env node
// gate.mjs — the two-stage TRUST GATE, generalized to ANY artifact.
//
// The measured finding: ask an LLM to "write a lint rule" and 84-96% of the
// checkers SILENTLY LEAK — they pass the test their own author wrote, then miss a
// real violation or false-alarm on clean code. This gate is the defense: it takes
// an artifact and an INDEPENDENT, prose-derived gold set, EXECUTES the artifact
// against every gold case via the real ESLint Linter API, and computes
// precision/recall. Ship only P=R=1. Anything less abstains WITH the counterexample.
//
// It gates ALL buckets, not just synthesized rules:
//   - MAPPED     : a stock rule id ("no-console") — the intent match can still be wrong.
//   - CONFIGURED : a meta-rule ("no-restricted-syntax" + selector) — a typo'd selector
//                  matches nothing forever and leaks silently. THIS is the workhorse case.
//   - SYNTHESIZED: a custom rule module — the classic 84-96% leak case.
//
// Artifact shapes (JSON):
//   { "type":"config", "ruleId":"no-console", "options":["error",{allow:["warn"]}] }
//   { "type":"config", "ruleId":"no-restricted-syntax",
//     "options":["error",{selector:"...",message:"..."}] }
//   { "type":"config", "ruleId":"@typescript-eslint/no-explicit-any" }   // plugin auto-resolved
//   { "type":"rule-module", "modulePath":"./generated/x.js", "slug":"x" } // arc/<slug>
// Optional on any artifact: options, languageOptions, linterOptions, plugins (pre-resolved).
//
// Gold shape (JSON array): [{ code, label:"violating"|"compliant", note }]
//
// Usage (CLI):
//   NODE_PATH=<repo>/node_modules node gate.mjs --artifact a.json --gold g.json [--cwd <repo>] [--json]
// Module:
//   import { gate } from "./gate.mjs";
//   const res = await gate({ artifact, gold, cwd });   // {status, precision, recall, counterexample,...}

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

// ---- dependency resolution: prefer the TARGET repo's toolchain, fall back to NODE_PATH ----
export function makeResolver(cwd) {
  const fromCwd = createRequire(path.join(cwd, "__gate_anchor__.js"));
  const fromHere = createRequire(import.meta.url); // also honors NODE_PATH
  return {
    require(id) { try { return fromCwd(id); } catch { return fromHere(id); } },
    resolve(id) { try { return fromCwd.resolve(id); } catch { return fromHere.resolve(id); } },
    tryRequire(id) { try { return this.require(id); } catch { return null; } },
  };
}

// eslint-plugin module name from a rule namespace ("@typescript-eslint" -> "@typescript-eslint/eslint-plugin").
function pluginModuleName(ns) {
  if (ns.startsWith("@")) {
    const slash = ns.indexOf("/");
    if (slash === -1) return `${ns}/eslint-plugin`;
    return `${ns.slice(0, slash)}/eslint-plugin-${ns.slice(slash + 1)}`;
  }
  return `eslint-plugin-${ns}`;
}

// Split a rule id into { ns, rule }. Core rules have ns=null.
function splitRuleId(id) {
  if (!id.includes("/")) return { ns: null, rule: id };
  if (id.startsWith("@")) {
    const parts = id.split("/");
    if (parts.length === 2) return { ns: parts[0], rule: parts[1] };       // @ts-eslint/rule
    return { ns: `${parts[0]}/${parts[1]}`, rule: parts.slice(2).join("/") }; // @scope/plugin/rule
  }
  const i = id.indexOf("/");
  return { ns: id.slice(0, i), rule: id.slice(i + 1) };
}

function normalizeOptions(options) {
  if (options === undefined || options === null) return "error";
  if (Array.isArray(options)) return options;         // ["error", {...}]
  if (typeof options === "string" || typeof options === "number") return options; // severity only
  return ["error", options];                          // bare options object -> default severity
}

async function loadRuleModule(resolver, modulePath, cwd) {
  const abs = path.isAbsolute(modulePath) ? modulePath : path.resolve(cwd, modulePath);
  if (!fs.existsSync(abs)) throw new Error(`rule module not found: ${abs}`);
  let mod;
  try {
    mod = resolver.require(abs);
  } catch (e) {
    if (String(e.code) === "ERR_REQUIRE_ESM" || /Cannot use import/.test(String(e.message))) {
      mod = await import(`file://${abs}`);
    } else throw e;
  }
  return mod && mod.default ? mod.default : mod;
}

// Build the flat-config array to run this artifact, plus the ruleId whose messages count as a hit.
export async function buildFlatConfig(artifact, { cwd = process.cwd(), resolver } = {}) {
  const r = resolver || makeResolver(cwd);
  const tsParser = r.tryRequire("@typescript-eslint/parser");
  const warnings = [];
  const languageOptions = {
    ecmaVersion: 2022,
    sourceType: "module",
    ...(tsParser ? { parser: tsParser } : {}),
    ...(artifact.languageOptions || {}),
  };
  const cfg = { languageOptions, plugins: { ...(artifact.plugins || {}) }, rules: {} };
  if (artifact.linterOptions) cfg.linterOptions = artifact.linterOptions;

  let attribution;
  const type = artifact.type || (artifact.modulePath ? "rule-module" : "config");

  if (type === "rule-module") {
    const slug = artifact.slug || path.basename(artifact.modulePath).replace(/\.[cm]?js$/, "");
    const ruleModule = await loadRuleModule(r, artifact.modulePath, cwd);
    cfg.plugins.arc = { rules: { [slug]: ruleModule } };
    attribution = `arc/${slug}`;
    cfg.rules[attribution] = normalizeOptions(artifact.options);
  } else {
    const id = artifact.ruleId;
    if (!id) throw new Error("config artifact needs a ruleId");
    const { ns } = splitRuleId(id);
    if (ns && !cfg.plugins[ns]) {
      const modName = pluginModuleName(ns);
      const plugin = r.tryRequire(modName);
      if (!plugin) {
        warnings.push(`plugin "${ns}" (${modName}) not resolvable from cwd; rule "${id}" cannot load`);
      } else {
        cfg.plugins[ns] = plugin;
      }
    }
    attribution = id;
    cfg.rules[id] = normalizeOptions(artifact.options);
  }
  return { config: [cfg], attribution, warnings, Linter: r.require("eslint").Linter };
}

// Does the artifact flag a violation on this one code string? (throws propagate as crash)
// No filename is passed: a flat config object with no `files` key applies to unnamed
// source, and the TS parser (attached via languageOptions) handles TS* selectors.
// Passing a "*.ts" filename would make flat config report "no matching configuration".
function flags(linter, config, attribution, code) {
  const msgs = linter.verify(code, config);
  const fatal = msgs.find((m) => m.fatal);
  if (fatal) throw new Error(`parse error: ${fatal.message}`);
  return msgs.some((m) => m.ruleId === attribution);
}

// ---- the gate ----
export async function gate({ artifact, gold, cwd = process.cwd() }) {
  const resolver = makeResolver(cwd);
  if (!Array.isArray(gold) || gold.length === 0) {
    return { status: "crash", covered: false, note: "no gold cases — cannot gate", counterexample: null };
  }
  let built;
  try {
    built = await buildFlatConfig(artifact, { cwd, resolver });
  } catch (e) {
    return { status: "crash", covered: false, note: `build failed: ${e.message}`, counterexample: null };
  }
  const { config, attribution, warnings } = built;
  const linter = new built.Linter();

  let tp = 0, fp = 0, fn = 0, tn = 0;
  const misses = [];
  let counterexample = null;

  for (const c of gold) {
    if (!c || typeof c.code !== "string" || (c.label !== "violating" && c.label !== "compliant")) {
      return { status: "crash", covered: true, note: `malformed gold case: ${JSON.stringify(c)}`, counterexample: c || null };
    }
    let flagged;
    try {
      flagged = flags(linter, config, attribution, c.code);
    } catch (e) {
      return {
        status: "crash", covered: true, attribution, warnings,
        note: `crashed on gold case: ${String(e.message).split("\n")[0].slice(0, 120)}`,
        counterexample: { kind: "CRASH", ...c },
      };
    }
    const shouldFlag = c.label === "violating";
    if (shouldFlag && flagged) tp++;
    else if (shouldFlag && !flagged) {
      fn++;
      const cx = { kind: "MISS", ...c };
      misses.push(`MISS(${c.note || c.code.slice(0, 40)})`);
      if (!counterexample) counterexample = cx;
    } else if (!shouldFlag && flagged) {
      fp++;
      const cx = { kind: "FALSE_POSITIVE", ...c };
      misses.push(`FALSE+(${c.note || c.code.slice(0, 40)})`);
      if (!counterexample) counterexample = cx;
    } else tn++;
  }

  const precision = tp + fp === 0 ? (fn === 0 ? 1 : 0) : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const perfect = precision === 1 && recall === 1 && tp > 0;
  return {
    status: perfect ? "keep" : "abstain-gold",
    covered: true, attribution, warnings,
    tp, fp, fn, tn, precision, recall,
    counterexample: perfect ? null : counterexample,
    note: perfect
      ? `sound on gold (P=1.00 R=1.00, ${tp}+ / ${tn}- )`
      : `SILENT LEAK caught: ${misses.join(" ")}`,
  };
}

// ---- CLI ----
function parseArgs(argv) {
  const a = { cwd: process.cwd(), json: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--artifact") a.artifact = argv[++i];
    else if (k === "--gold") a.gold = argv[++i];
    else if (k === "--cwd") a.cwd = path.resolve(argv[++i] ?? ".");
    else if (k === "--json") a.json = true;
    else if (k === "--help" || k === "-h") a.help = true;
    else { process.stderr.write(`gate: unknown arg ${k}\n`); process.exit(2); }
  }
  return a;
}

const HELP = `gate.mjs — execute an artifact against an independent gold set; ship only P=R=1.

  --artifact <file>  JSON artifact: {type:"config"|"rule-module", ...}
  --gold <file>      JSON array: [{code,label:"violating"|"compliant",note}]
  --cwd <dir>        target repo whose eslint/parser/plugins to load (default: cwd)
  --json             emit the raw result object
  --help

Exit code: 0 keep · 1 abstain-gold (leaked) · 3 crash · 2 usage.
`;

async function mainCli() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.artifact || !args.gold) { process.stdout.write(HELP); process.exit(args.help ? 0 : 2); }
  const readJson = (p) => JSON.parse(fs.readFileSync(path.resolve(p), "utf8"));
  let artifact, gold;
  try { artifact = readJson(args.artifact); } catch (e) { process.stderr.write(`gate: bad --artifact: ${e.message}\n`); process.exit(2); }
  try { gold = readJson(args.gold); } catch (e) { process.stderr.write(`gate: bad --gold: ${e.message}\n`); process.exit(2); }

  const res = await gate({ artifact, gold, cwd: args.cwd });
  if (args.json) { process.stdout.write(JSON.stringify(res, null, 2) + "\n"); }
  else {
    const label = { keep: "KEEP ✓", "abstain-gold": "ABSTAIN ✗ (leaked)", crash: "CRASH ✗" }[res.status];
    process.stdout.write(`\n  artifact: ${artifact.ruleId || artifact.modulePath} -> ${res.attribution || "?"}\n`);
    process.stdout.write(`  verdict : ${label}\n`);
    if (res.tp !== undefined) process.stdout.write(`  scores  : tp=${res.tp} fp=${res.fp} fn=${res.fn} tn=${res.tn}  P=${res.precision.toFixed(2)} R=${res.recall.toFixed(2)}\n`);
    process.stdout.write(`  note    : ${res.note}\n`);
    if (res.counterexample) {
      const cx = res.counterexample;
      process.stdout.write(`  counterexample [${cx.kind}] (${cx.label}): ${JSON.stringify(cx.code)}${cx.note ? "  // " + cx.note : ""}\n`);
      process.stdout.write(`  -> DECLARE this rule as prose and record this counterexample; do not ship the leaky enforcement.\n`);
    }
    if (res.warnings && res.warnings.length) for (const w of res.warnings) process.stdout.write(`  warning : ${w}\n`);
    process.stdout.write("\n");
  }
  process.exit(res.status === "keep" ? 0 : res.status === "crash" ? 3 : 1);
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invoked) mainCli().catch((e) => { process.stderr.write(`gate: ${e.stack || e}\n`); process.exit(3); });
