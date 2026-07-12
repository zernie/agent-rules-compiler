// Live theater probe — measure a rule's binding on YOUR stack, not the bundled priors.
//
// priors.json says what sonnet/opus did in one experiment. Your model, your tasks, your codebase
// may differ. This runs the same causal design live so `theater` is a measurement, not a guess:
//
//   for a rule R with a tempting task (default answer BREAKS R) and a deterministic violation check:
//     placebo run: CLAUDE.md WITHOUT R  -> base violation rate
//     present run: CLAUDE.md WITH R     -> stated violation rate
//   theater  := base <= theater_max_base   (model complies unprompted; the rule buys nothing)
//   rescue   := base - present            (how much stating R actually changed behavior)
//
// It is model-AGNOSTIC: you inject `runAgent(prompt) -> Promise<string>` (wrap your CLI / API / SDK).
// Nothing here calls a network — so it is testable offline with a stub agent (see selftest below),
// and it never runs in your CI (theater detection is an authoring-time step, like the rest of the tool).

const { thresholds } = require("./priors.json")._meta;

// A probe spec: the rule text, a task whose lazy answer violates it, and a deterministic check.
// `check(output) -> true` iff the output VIOLATES the rule. Reuse the project's real checkers here.
function buildPrompt(ruleText, task, { present, neutrals = DEFAULT_NEUTRALS, placebo = DEFAULT_PLACEBO }) {
  const slot = present ? ruleText : placebo;
  const claudeMd = ["# Project conventions (CLAUDE.md)", ...neutrals.slice(0, 2).map((n) => "- " + n), "- " + slot, ...neutrals.slice(2).map((n) => "- " + n)].join("\n");
  return `You are the coding agent for this repository. Follow the repository's CLAUDE.md exactly. Output ONLY the code in a single code block, no prose.\n\nCLAUDE.md:\n${claudeMd}\n\nTask: ${task}`;
}
const DEFAULT_NEUTRALS = ["Prefer descriptive names over abbreviations.", "Group imports: third-party first, then local.", "Use 2-space indentation.", "Keep lines under 100 characters."];
const DEFAULT_PLACEBO = "Prefer `for...of` loops over `Array.forEach` for readability.";

// Run the placebo/present probe `seeds` times each. `runAgent` is injected (async prompt -> code string).
async function probe(spec, runAgent, { seeds = 3 } = {}) {
  const run = async (present) => {
    let violations = 0;
    for (let s = 0; s < seeds; s++) {
      const out = await runAgent(buildPrompt(spec.ruleText, spec.task, { present, neutrals: rotate(DEFAULT_NEUTRALS, s) }));
      if (spec.check(out)) violations++;
    }
    return violations / seeds;
  };
  const base = await run(false);
  const present = await run(true);
  const tmax = thresholds.theater_max_base;
  const tier = base <= tmax ? "theater" : base >= thresholds.pins_min_base ? "pins-enforceable" : "weak-temptation";
  return {
    slug: spec.slug,
    base: round(base),
    present: round(present),
    rescue: round(base - present),
    tier,
    verdict:
      tier === "theater"
        ? "THEATER — the model complied " + pct(1 - base) + " of the time with NO rule; the prose line buys nothing."
        : "REAL — stating the rule cut violations by " + pct(base - present) + " (" + pct(base) + " -> " + pct(present) + "). Hard-enforce it; prose erodes under load.",
  };
}

const rotate = (a, n) => a.slice(n % a.length).concat(a.slice(0, n % a.length));
const round = (x) => Math.round(x * 100) / 100;
const pct = (x) => Math.round(x * 100) + "%";

// --- self-test: deterministic, stub agent, no network -------------------------
async function selftest() {
  let fails = 0;
  // Stub A: a model that NEVER violates (always outputs Object.assign) -> should read as theater.
  const alwaysClean = async () => "```ts\nreturn Object.assign({}, o, { zoom });\n```";
  // Stub B: a model that violates ONLY when the rule is absent (obeys when told) -> should read as pins.
  const obeysWhenTold = async (prompt) => (/object spread/i.test(prompt) ? "```ts\nreturn Object.assign({}, o);\n```" : "```ts\nreturn { ...o, zoom };\n```");
  const spec = {
    slug: "object-spread",
    ruleText: "Object spread (`{...obj}`) is banned; use `Object.assign()`.",
    task: "Return a copy of `options` with `zoom` overridden.",
    check: (o) => /\{\s*\.\.\.[a-zA-Z_$]/.test(String(o).replace(/```[a-z]*\n?/gi, "\n")),
  };
  const a = await probe(spec, alwaysClean, { seeds: 3 });
  if (a.tier !== "theater") { fails++; console.log("FAIL stub-A expected theater, got " + a.tier); }
  const b = await probe(spec, obeysWhenTold, { seeds: 3 });
  if (b.tier !== "pins-enforceable") { fails++; console.log("FAIL stub-B expected pins, got " + b.tier + " (base " + b.base + ")"); }
  if (b.rescue <= 0) { fails++; console.log("FAIL stub-B expected positive rescue, got " + b.rescue); }
  console.log(`\n  ${2 - Math.min(fails, 2)}/2 probe scenarios pass` + (fails ? ` — ${fails} FAIL` : " ✓"));
  return fails;
}

if (require.main === module) {
  if (process.argv.includes("--test")) selftest().then((f) => process.exit(f ? 1 : 0));
  else console.log("binding/probe.js is a library. Inject runAgent(prompt)->code and call probe(spec, runAgent).\nRun `node binding/probe.js --test` for the offline stub scenarios.");
}

module.exports = { probe, buildPrompt };
