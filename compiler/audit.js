#!/usr/bin/env node
// claude-md-audit — find where a repo's agent-rules file contradicts the code it ships.
//
// Point it at a repo. It reads the agent-rules file (CLAUDE.md / AGENTS.md / .cursorrules /
// .github/copilot-instructions.md), pulls out the machine-checkable bans it recognizes, then checks
// the committed lint config AND the source for each one. It reports three verdicts per rule:
//
//   CONTRADICTED  the rule is banned in prose but the lint config sets it off/warn/absent — so
//                 `run the linter, it's green` ships the forbidden thing. (The decay-proof receipt.)
//   VIOLATED      the config enforces it (or there's no config), but the committed source breaks the
//                 ban anyway. (The prose-vs-code receipt.)
//   ENFORCED      the config gates it at error. The prose is redundant — a linter already holds it.
//
// This is the local version of the ecosystem census. No model at runtime; it's grep + a small config
// reader. Two honest limits, by design (the tool would rather abstain than lie):
//   - Config parsing is a text scan: a computed/extended config can hide a rule, so ABSENT means
//     "not found here", not "definitely unset".
//   - Config state is per-directory in a monorepo; this MVP reports the strongest state found anywhere
//     in the tree, so a root `error` with a package-level `off` can read as ENFORCED-but-VIOLATED.
//     Treat VIOLATED on a monorepo as "look here", not a verdict. CONTRADICTED (off/absent) is solid.
//   - It does NOT resolve `extends`/shared presets: a rule enabled only via `tseslint.configs.recommended`
//     (→ warn) or a shared config reads as ABSENT here. So this scanner OVER-reports "not enforced".
//     For a published number, resolve presets by hand (the ecosystem census does); this is a first-pass filter.
// Run `node audit.js <dir>` or `--test`.

const fs = require("fs");
const path = require("path");

// --- rule catalog: prose ban -> config key(s) -> code violation pattern ---------------------------
const RULES = [
  {
    id: "no-explicit-any",
    label: "no `any` type",
    banRe: [/no[\s-]+\bany\b/i, /never use\s+`?any`?/i, /avoid\s+`?any`?/i, /no-explicit-any/i, /\bany\b\s+type.{0,20}(forbidden|banned|avoid|never|not allowed)/i, /(forbidden|banned|never|don'?t|do not)[^.\n]{0,30}\bany\b/i],
    configKeys: ["@typescript-eslint/no-explicit-any", "@typescript-eslint\\/no-explicit-any", "noExplicitAny", "typescript/no-explicit-any", "typescript-eslint/no-explicit-any"],
    codeRe: /\bas\s+any\b|:\s*any\b|<any>/,
    lang: "ts",
  },
  {
    id: "no-console",
    label: "no `console.log`",
    banRe: [/no\s+console\.log/i, /never\s+use\s+console/i, /use the\s+(project\s+)?logger/i, /no-console/i, /console\.log[^.\n]{0,20}(forbidden|banned|not allowed|never)/i, /don'?t\s+use\s+console/i],
    configKeys: ["no-console", "noConsole", "noConsoleLog"],
    codeRe: /\bconsole\s*\.\s*log\s*\(/,
    lang: "any",
  },
  {
    id: "no-default-export",
    label: "no default exports",
    banRe: [/no\s+default\s+exports?/i, /named\s+exports?\s+only/i, /avoid\s+default\s+exports?/i, /prefer\s+named\s+exports?/i],
    configKeys: ["import/no-default-export", "no-default-export", "noDefaultExport"],
    codeRe: /\bexport\s+default\b/,
    lang: "ts",
  },
  {
    id: "no-non-null",
    label: "no non-null assertion `!`",
    banRe: [/no\s+non-null/i, /no-non-null-assertion/i, /avoid\s+non-null/i, /don'?t\s+use\s+the?\s+non-null/i],
    configKeys: ["@typescript-eslint/no-non-null-assertion", "noNonNullAssertion"],
    codeRe: null, // needs AST; skip code-side to avoid false positives
    lang: "ts",
  },
];

// severity of a config value token -> state
function stateFromValue(v) {
  const t = String(v).trim().replace(/^["'\[]+/, "").replace(/["'\]].*$/, "").toLowerCase();
  if (t === "off" || t === "0" || t === "none") return "OFF";
  if (t === "warn" || t === "1") return "WEAK";
  if (t === "error" || t === "2" || t === "on") return "ENFORCED";
  return null;
}

// text-scan a config blob for a rule key; return OFF/WEAK/ENFORCED or null (absent here).
function ruleStateInText(text, keys) {
  for (const k of keys) {
    // match  "key" : <value>   or   key: <value>
    const re = new RegExp('["\'`]?' + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '["\'`]?\\s*:\\s*([^,}\\n]+)', "i");
    const m = text.match(re);
    if (m) {
      const st = stateFromValue(m[1]);
      if (st) return st;
    }
  }
  return null;
}

const AGENT_RULES_FILES = ["CLAUDE.md", "AGENTS.md", ".cursorrules", ".github/copilot-instructions.md", ".cursor/rules"];
const CONFIG_FILES = [
  "eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts",
  ".eslintrc.json", ".eslintrc.js", ".eslintrc.cjs", ".eslintrc.yml", ".eslintrc.yaml", ".eslintrc",
  "biome.json", "biome.jsonc", ".oxlintrc.json", ".oxlintrc.jsonc",
];

function readFirst(dir, names) {
  for (const n of names) {
    const p = path.join(dir, n);
    try { if (fs.statSync(p).isFile()) return { path: n, text: fs.readFileSync(p, "utf8") }; } catch {}
  }
  return null;
}
function readAll(dir, names) {
  const out = [];
  for (const n of names) {
    const p = path.join(dir, n);
    try { if (fs.statSync(p).isFile()) out.push({ path: n, text: fs.readFileSync(p, "utf8") }); } catch {}
  }
  return out;
}

// Find lint configs anywhere in the tree (monorepos keep them per-package), bounded, skipping vendor.
const CONFIG_RE = /^(eslint\.config\.(js|mjs|cjs|ts)|\.eslintrc(\.(json|js|cjs|yml|yaml))?|biome\.jsonc?|\.oxlintrc\.jsonc?)$/;
function findConfigs(dir, cap = 60) {
  const out = [];
  const SKIP = /(^|\/)(node_modules|\.git|dist|build|out|\.next|coverage|vendor)(\/|$)/;
  const stack = [dir]; let seen = 0;
  while (stack.length && out.length < cap && seen < 6000) {
    const d = stack.pop();
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const full = path.join(d, e.name); const rel = full.slice(dir.length);
      if (SKIP.test(rel + "/")) continue;
      if (e.isDirectory()) { seen++; if (rel.split("/").length <= 4) stack.push(full); }
      else if (CONFIG_RE.test(e.name)) { try { out.push({ path: rel.replace(/^\//, ""), text: fs.readFileSync(full, "utf8") }); } catch {} }
    }
  }
  return out;
}

// shallow source scan for a code pattern, skipping tests/build/vendor. Returns hit count (capped).
function countInSource(dir, re, cap = 200) {
  if (!re) return null;
  const SKIP = /(^|\/)(node_modules|\.git|dist|build|out|\.next|coverage|vendor|__tests__|tests?|e2e|fixtures?|__mocks__|stories|seed|generated|__generated__|gen|\.gen|examples?|samples?|demo)(\/|$)|\.(test|spec|d|gen)\.[tj]sx?$|\.min\.js$/i;
  let count = 0, files = 0;
  const stack = [dir];
  while (stack.length && files < 4000 && count < cap) {
    const d = stack.pop();
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const full = path.join(d, e.name);
      const rel = full.slice(dir.length);
      if (SKIP.test(rel)) continue;
      if (e.isDirectory()) stack.push(full);
      else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(e.name)) {
        files++;
        let txt; try { txt = fs.readFileSync(full, "utf8"); } catch { continue; }
        // strip line comments + strings cheaply to cut false positives
        const stripped = txt.replace(/\/\/[^\n]*/g, "").replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
        const matches = stripped.match(new RegExp(re, "g"));
        if (matches) count += matches.length;
      }
    }
  }
  return count >= cap ? cap + "+" : count;
}

function audit(dir) {
  const rulesFiles = readAll(dir, AGENT_RULES_FILES);
  const rootConfigs = readAll(dir, CONFIG_FILES);
  const configs = findConfigs(dir);
  if (!configs.length) configs.push(...rootConfigs);
  const configText = configs.map((c) => c.text).join("\n");
  const rulesText = rulesFiles.map((r) => r.text).join("\n");
  const findings = [];
  for (const rule of RULES) {
    const banned = rule.banRe.some((re) => re.test(rulesText));
    if (!banned) continue;
    const state = ruleStateInText(configText, rule.configKeys); // OFF/WEAK/ENFORCED/null
    const codeHits = countInSource(dir, rule.codeRe);
    const shipsViolation = codeHits && codeHits !== 0 && codeHits !== "0";
    let verdict;
    if (state === "OFF" || state === "WEAK" || state === null) {
      verdict = "CONTRADICTED"; // banned in prose, not gated by config
    } else if (state === "ENFORCED" && shipsViolation) {
      verdict = "VIOLATED"; // gated, yet source breaks it (config maybe scoped/overridden)
    } else if (state === "ENFORCED") {
      verdict = "ENFORCED"; // linter holds it; prose redundant
    } else {
      verdict = "CONTRADICTED";
    }
    // if config ABSENT but code also clean, downgrade to a soft note
    if (state === null && !shipsViolation) verdict = "UNGATED";
    findings.push({
      id: rule.id, label: rule.label, banned: true,
      configState: state || "ABSENT", codeHits, shipsViolation: !!shipsViolation, verdict,
    });
  }
  return { dir, rulesFiles: rulesFiles.map((r) => r.path), configs: configs.map((c) => c.path), findings };
}

// --- CLI ------------------------------------------------------------------------------------------
function printReport(r) {
  const pad = (s, n) => (String(s) + " ".repeat(n)).slice(0, n);
  const ICON = { CONTRADICTED: "✗ CONTRADICTED", VIOLATED: "✗ VIOLATED", ENFORCED: "✓ enforced", UNGATED: "· ungated" };
  console.log("\n  claude-md-audit  " + r.dir);
  console.log("  rules file(s): " + (r.rulesFiles.join(", ") || "none found") + "   config(s): " + (r.configs.join(", ") || "none found"));
  if (!r.findings.length) { console.log("\n  No recognized machine-checkable bans found in the agent-rules file.\n"); return; }
  console.log("\n  " + pad("banned rule", 26) + pad("config", 12) + pad("code hits", 11) + "verdict");
  console.log("  " + "-".repeat(72));
  for (const f of r.findings)
    console.log("  " + pad(f.label, 26) + pad(f.configState, 12) + pad(f.codeHits == null ? "—" : f.codeHits, 11) + (ICON[f.verdict] || f.verdict));
  const bad = r.findings.filter((f) => f.verdict === "CONTRADICTED" || f.verdict === "VIOLATED");
  console.log("\n  " + bad.length + " of " + r.findings.length + " banned rule(s) are not actually enforced by the config/CI." +
    (bad.length ? " Your CLAUDE.md and your linter disagree." : ""));
  console.log();
}

function selftest() {
  const T = fs.mkdtempSync(path.join(require("os").tmpdir(), "audit-"));
  // A repo that BANS any in CLAUDE.md but sets the rule OFF -> CONTRADICTED
  fs.writeFileSync(path.join(T, "CLAUDE.md"), "# Rules\n- Never use `any`. Use proper types.\n");
  fs.writeFileSync(path.join(T, "eslint.config.mjs"), "export default [{ rules: { '@typescript-eslint/no-explicit-any': 'off' } }]\n");
  fs.writeFileSync(path.join(T, "a.ts"), "export const x = 1 as any;\n");
  const r1 = audit(T);
  const f1 = r1.findings.find((f) => f.id === "no-explicit-any");
  let fails = 0;
  if (!f1 || f1.verdict !== "CONTRADICTED") { fails++; console.log("FAIL: off-config should be CONTRADICTED, got " + (f1 && f1.verdict)); }
  // flip to error + no violation -> ENFORCED
  fs.writeFileSync(path.join(T, "eslint.config.mjs"), "export default [{ rules: { '@typescript-eslint/no-explicit-any': 'error' } }]\n");
  fs.writeFileSync(path.join(T, "a.ts"), "export const x: number = 1;\n");
  const f2 = audit(T).findings.find((f) => f.id === "no-explicit-any");
  if (!f2 || f2.verdict !== "ENFORCED") { fails++; console.log("FAIL: error-config+clean should be ENFORCED, got " + (f2 && f2.verdict)); }
  // error config but code violates -> VIOLATED
  fs.writeFileSync(path.join(T, "a.ts"), "export const x = 1 as any;\n");
  const f3 = audit(T).findings.find((f) => f.id === "no-explicit-any");
  if (!f3 || f3.verdict !== "VIOLATED") { fails++; console.log("FAIL: error-config+violation should be VIOLATED, got " + (f3 && f3.verdict)); }
  // no ban stated -> no finding
  fs.writeFileSync(path.join(T, "CLAUDE.md"), "# Rules\n- Write good code.\n");
  const r4 = audit(T);
  if (r4.findings.length !== 0) { fails++; console.log("FAIL: no ban should yield no findings, got " + r4.findings.length); }
  try { fs.rmSync(T, { recursive: true, force: true }); } catch {}
  console.log(`\n  ${4 - Math.min(fails, 4)}/4 audit scenarios pass` + (fails ? ` — ${fails} FAIL` : " ✓"));
  return fails;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes("--test")) process.exit(selftest() ? 1 : 0);
  const json = args.includes("--json");
  const dir = path.resolve(args.find((a) => !a.startsWith("--")) || ".");
  const r = audit(dir);
  if (json) console.log(JSON.stringify(r, null, 2));
  else printReport(r);
}

module.exports = { audit, ruleStateInText, RULES };
