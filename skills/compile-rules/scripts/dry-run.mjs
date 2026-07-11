#!/usr/bin/env node
// dry-run.mjs — execute a PROPOSED artifact against the ACTUAL target repo.
//
// The gate proves an artifact is sound on a tiny gold set. The dry-run proves it
// behaves sanely at repo scale, and surfaces the two signals that a gold set can't:
//
//   MANY hits  -> the rule is real but the repo is dirty. Don't turn CI red on day one:
//                 hand the sample to a human and BASELINE (error-on-new-only).
//   ZERO hits  -> if the CLAUDE.md complains about this exact thing, a rule that finds
//                 NOTHING is the probable silent-leak (a typo'd selector, wrong node type,
//                 name-based miss). Pass --expect-hits to make zero a hard flag.
//
// Reuses the SAME flat-config builder as the gate, so what you dry-run is exactly what
// the gate scored. Handles flat + legacy toolchains (deps resolved from --cwd), skips
// node_modules/.git, and fails soft when no files match.
//
// Usage:
//   NODE_PATH=<repo>/node_modules node dry-run.mjs --artifact a.json --cwd <repo> \
//       [--glob '**/*.{js,ts}'] [--samples 10] [--expect-hits] [--triage-threshold 25] [--json]

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { buildFlatConfig, makeResolver } from "./gate.mjs";

function parseArgs(argv) {
  const a = { cwd: process.cwd(), glob: "**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}", samples: 10, expectHits: false, triage: 25, json: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--artifact") a.artifact = argv[++i];
    else if (k === "--cwd") a.cwd = path.resolve(argv[++i] ?? ".");
    else if (k === "--glob") a.glob = argv[++i];
    else if (k === "--samples") a.samples = parseInt(argv[++i], 10);
    else if (k === "--expect-hits") a.expectHits = true;
    else if (k === "--triage-threshold") a.triage = parseInt(argv[++i], 10);
    else if (k === "--json") a.json = true;
    else if (k === "--help" || k === "-h") a.help = true;
    else { process.stderr.write(`dry-run: unknown arg ${k}\n`); process.exit(2); }
  }
  return a;
}

const HELP = `dry-run.mjs — run a proposed artifact against the real repo; report hits + the two signals.

  --artifact <file>       JSON artifact (same shape gate.mjs takes)
  --cwd <dir>             target repo (deps + files resolved here). default: cwd
  --glob <pattern>       files to scan. default: **/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}
  --samples <n>          how many hits to print (file:line + message). default: 10
  --expect-hits          treat ZERO hits as a probable silent leak (hard flag)
  --triage-threshold <n> hits above this -> "human triage + baseline error-on-new". default: 25
  --json                 emit the raw result object

Exit code: 0 normal · 1 flagged (zero hits when --expect-hits) · 2 usage · 3 crash.
`;

// minimal glob -> RegExp on a POSIX relative path. Supports **, *, ?, {a,b}, literals.
function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") { re += ".*"; i++; if (glob[i + 1] === "/") i++; }
      else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === ".") re += "\\.";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      const alts = glob.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&"));
      re += `(${alts.join("|")})`;
      i = end;
    } else if ("+^$()|[]\\".includes(c)) re += "\\" + c;
    else re += c;
  }
  return new RegExp("^" + re + "$");
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".next", "out"]);

function walk(root, rx, out) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const abs = path.join(root, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(abs, rx, out);
    } else if (e.isFile()) {
      out.push(abs);
    }
  }
}

async function dryRun({ artifactPath, cwd, glob, samples, expectHits, triage }) {
  if (!fs.existsSync(cwd)) return { status: "crash", note: `--cwd does not exist: ${cwd}` };
  let artifact;
  try { artifact = JSON.parse(fs.readFileSync(path.resolve(artifactPath), "utf8")); }
  catch (e) { return { status: "crash", note: `bad --artifact: ${e.message}` }; }

  const resolver = makeResolver(cwd);
  let built, Linter;
  try {
    built = await buildFlatConfig(artifact, { cwd, resolver });
    Linter = built.Linter;
  } catch (e) { return { status: "crash", note: `build failed: ${e.message}`, warnings: [] }; }

  const rx = globToRegExp(glob);
  const all = [];
  walk(cwd, rx, all);
  const files = all
    .map((f) => ({ abs: f, rel: path.relative(cwd, f).split(path.sep).join("/") }))
    .filter((f) => rx.test(f.rel));

  if (files.length === 0) {
    return { status: "no-files", attribution: built.attribution, note: `no files matched ${glob} under ${cwd}`, warnings: built.warnings, files: 0, hits: 0, samples: [] };
  }

  const linter = new Linter();
  let hits = 0, scanned = 0, parseErrors = 0;
  const sampleHits = [];
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f.abs, "utf8"); } catch { continue; }
    scanned++;
    let msgs;
    // No filename: a bare flat config (no `files`) would report "no matching configuration"
    // for .ts/.tsx. The TS parser is attached via languageOptions, so TS content still parses;
    // we report the path from f.rel, and line/column come from the rule, not the filename.
    try { msgs = linter.verify(text, built.config); }
    catch { parseErrors++; continue; }
    for (const m of msgs) {
      if (m.fatal) { parseErrors++; break; }
      if (m.ruleId === built.attribution) {
        hits++;
        if (sampleHits.length < samples) {
          sampleHits.push({ file: f.rel, line: m.line ?? 0, column: m.column ?? 0, message: m.message });
        }
      }
    }
  }

  const flags = [];
  if (hits === 0 && expectHits) {
    flags.push("SILENT-LEAK: zero hits on a rule expected to fire — check the selector/node type (typo, name-based miss, wrong parser).");
  }
  if (hits > triage) {
    flags.push(`MANY HITS (${hits} > ${triage}): human triage before enforcing. Baseline as error-on-new-only (e.g. eslint --fix disabled + a suppressions file / lint-staged on changed lines) so CI does not go red on legacy code.`);
  }
  return {
    status: hits === 0 && expectHits ? "flagged" : "ok",
    attribution: built.attribution, warnings: built.warnings,
    files: scanned, parseErrors, hits, expectHits, triage,
    samples: sampleHits, flags,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.artifact) { process.stdout.write(HELP); process.exit(args.help ? 0 : 2); }
  const res = await dryRun({
    artifactPath: args.artifact, cwd: args.cwd, glob: args.glob,
    samples: args.samples, expectHits: args.expectHits, triage: args.triage,
  });
  if (args.json) { process.stdout.write(JSON.stringify(res, null, 2) + "\n"); process.exit(res.status === "crash" ? 3 : res.status === "flagged" ? 1 : 0); }

  if (res.status === "crash") { process.stderr.write(`dry-run: ${res.note}\n`); process.exit(3); }
  process.stdout.write(`\n  artifact -> ${res.attribution}\n`);
  if (res.status === "no-files") {
    process.stdout.write(`  ${res.note}\n  (fail-soft: nothing to scan)\n\n`);
    process.exit(0);
  }
  process.stdout.write(`  scanned : ${res.files} file(s)${res.parseErrors ? ` (${res.parseErrors} unparseable, skipped)` : ""}\n`);
  process.stdout.write(`  hits    : ${res.hits}\n`);
  if (res.samples.length) {
    process.stdout.write(`  sample  :\n`);
    for (const s of res.samples) process.stdout.write(`    ${s.file}:${s.line}:${s.column}  ${s.message}\n`);
    if (res.hits > res.samples.length) process.stdout.write(`    … and ${res.hits - res.samples.length} more\n`);
  }
  for (const w of res.warnings || []) process.stdout.write(`  warning : ${w}\n`);
  for (const f of res.flags) process.stdout.write(`  ⚑ ${f}\n`);
  if (!res.flags.length) process.stdout.write(`  ✓ no dry-run flags (hits within triage threshold; not expected-fire-with-zero).\n`);
  process.stdout.write("\n");
  process.exit(res.status === "flagged" ? 1 : 0);
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invoked) main().catch((e) => { process.stderr.write(`dry-run: ${e.stack || e}\n`); process.exit(3); });

export { dryRun };
