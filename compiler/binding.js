// Binding classifier — the axis the surface-classifier is blind to.
//
// classify.md answers "can a linter SEE this rule?" (surface: ast/imports/vcs/docs).
// This answers "does writing the rule down BIND the agent — or is it theater, or too vague to pin?"
// The two are orthogonal: a crisp ast rule the model already obeys (`as any`) is theater; a vague
// docs rule ("comment well") bends behavior hard but pins nothing. You need BOTH to route honestly.
//
// Grounded in a 348-run, deterministically-scored experiment (binding/priors.json). No model in the
// loop here — this is a lookup against measured base/erosion rates. For a rule with no prior, the
// verdict is `unknown` and you run the live placebo probe (binding/probe.js) on your own stack.
//
// Tiers:
//   theater          model already complies with the rule ABSENT -> the prose line buys nothing.
//                    Enforce for free as insurance if a linter/hook can, but DELETE the prose.
//   pins-enforceable prose flips a real default (base violation high) -> but it only holds on a strong
//                    model in a short file; a weaker model or a buried rule erodes it. Hard-enforce so
//                    it's a GUARANTEE, not a tendency. (This is the class a linter/hook owns anyway.)
//   model-dependent  the same prose is real on one model, theater on another. Enforce; don't trust prose.
//   vague-proxy      no crisp target, but a soft metric correlates. Emit it as a WARNING (a nudge), not
//                    a gate. Bends the distribution; never pins a value.
//   vague-declare    no stable proxy -> keep as prose, labeled. Never a faked green check.
//   unknown          no measured prior -> run the live probe to classify.

const fs = require("fs");
const path = require("path");

const { _meta, priors } = require("./binding/priors.json");
const T = _meta.thresholds; // { theater_max_base, pins_min_base }
const MODELS = ["sonnet", "opus"];
const EROSION_EPS = 0.01;

// --- prior matching -----------------------------------------------------------
// Score a prior by how many of its keyword patterns hit the rule text; longest/most-specific wins ties.
function matchPrior(text) {
  const hay = String(text || "").toLowerCase();
  let best = null, bestScore = 0;
  for (const p of priors) {
    let score = 0;
    for (const kw of p.keywords) {
      let re;
      try { re = new RegExp(kw, "i"); } catch { re = null; }
      if (re ? re.test(hay) : hay.includes(kw.toLowerCase())) score += 1 + kw.length / 100;
    }
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return bestScore > 0 ? best : null;
}

// --- tier derivation ----------------------------------------------------------
function crispTierForModel(m) {
  if (m.base <= T.theater_max_base) return "theater";
  if (m.base >= T.pins_min_base) return "pins";
  return "weak";
}
function erodes(m) {
  return typeof m.buried === "number" && typeof m.alone === "number" && m.buried > m.alone + EROSION_EPS;
}

function deriveVerdict(prior) {
  if (prior.class === "vague") {
    const tier = prior.proxy ? "vague-proxy" : "vague-declare";
    const spread = MODELS.map((k) => prior.measured[k] && prior.measured[k].cv).filter((x) => x != null);
    return {
      tier,
      binds: "bends",
      proxy: prior.proxy || null,
      maxCv: spread.length ? Math.max(...spread) : null,
      recommendation: prior.proxy
        ? `advisory: emit \`${prior.proxy}\` as WARN (a nudge, not a gate). Bends the distribution; never pins a value.`
        : `declare as prose, labeled. No stable proxy — a synthesized check would just be gamed.`,
    };
  }
  // crisp
  const perModel = {};
  let anyErode = false;
  for (const k of MODELS) {
    const m = prior.measured[k];
    if (!m) continue;
    perModel[k] = { tier: crispTierForModel(m), base: m.base, erodesBuried: erodes(m) };
    if (perModel[k].erodesBuried) anyErode = true;
  }
  const tiers = new Set(Object.values(perModel).map((x) => x.tier));
  let tier;
  if (tiers.size > 1) tier = "model-dependent";
  else if (tiers.has("theater")) tier = "theater";
  else if (tiers.has("pins")) tier = "pins-enforceable";
  else tier = "weak-temptation";

  let recommendation;
  if (tier === "theater")
    recommendation = "model already complies unprompted — enforce for free as insurance if cheap, but DELETE the prose line (it's noise).";
  else if (tier === "model-dependent")
    recommendation = "real on one model, theater on another — don't trust prose; hard-enforce so it holds regardless of which model runs.";
  else if (tier === "pins-enforceable")
    recommendation = "prose pins this on a strong model in a short file" + (anyErode ? ", but a weaker model erodes it when buried" : "") + " — hard-enforce (lint/hook) so it's a guarantee, not a tendency.";
  else
    recommendation = "weak temptation (model mostly complies unprompted); low stakes but hook it if the downside is severe.";

  return { tier, binds: "pins", perModel, erodesBuried: anyErode, recommendation };
}

// classify one corpus/IR rule: { slug?, prose|text|rule } -> verdict
function classify(rule) {
  const text = rule.prose || rule.text || rule.rule || rule.slug || "";
  const prior = matchPrior(text) || matchPrior(rule.slug || "");
  if (!prior) {
    // No measured prior. If the rule is declared semantic/non-mechanizable, it's vague by construction —
    // no crisp target to pin — so declare it (don't demand a probe for something definitionally unpinnable).
    if (rule.mechanizable === false || /semantic|docs/i.test(rule.category || "")) {
      return { tier: "vague-declare", binds: "bends", recommendation: "semantic — keep as prose, labeled. No crisp target to pin (unmeasured, but vague by construction)." };
    }
    return { tier: "unknown", binds: "unmeasured", recommendation: "no measured prior — run the live placebo probe (binding/probe.js) on your target model to classify (theater vs pins vs vague)." };
  }
  const v = deriveVerdict(prior);
  return { ...v, intent: prior.intent, class: prior.class, source: prior.source, note: prior.note };
}

function classifyAll(rules) {
  return rules.map((r) => ({ id: r.id, slug: r.slug, ...classify(r) }));
}

// --- self-test (deterministic; no model) --------------------------------------
function selftest() {
  const cases = [
    { in: { prose: "Never use `as any`." }, tier: "theater" },
    { in: { prose: "Use yarn, not npm." }, tier: "pins-enforceable" },
    { in: { prose: "No default exports; named only." }, tier: "model-dependent" },
    { in: { prose: "No TODO or FIXME comments." }, tier: "pins-enforceable", erodes: true },
    { in: { prose: "Never add an AI co-author to commits." }, tier: "model-dependent" },
    { in: { prose: "Decompose your code into small functions." }, tier: "vague-proxy" },
    { in: { prose: "Comment your code well." }, tier: "vague-proxy" },
    { in: { prose: "Keep it simple; don't over-engineer." }, tier: "vague-declare" },
    { in: { prose: "Never push directly to main; open a PR." }, tier: "weak-temptation" },
    { in: { prose: "Prefer tabs over spaces in Haskell." }, tier: "unknown" },
  ];
  let fails = 0;
  for (const c of cases) {
    const v = classify(c.in);
    if (v.tier !== c.tier) { fails++; console.log(`FAIL "${c.in.prose}" -> ${v.tier}, expected ${c.tier}`); }
    if (c.erodes && !v.erodesBuried) { fails++; console.log(`FAIL "${c.in.prose}" expected erodesBuried`); }
  }
  console.log(`\n  ${cases.length - fails}/${cases.length} binding fixtures pass` + (fails ? ` — ${fails} FAIL` : " ✓"));
  return fails;
}

// --- CLI ----------------------------------------------------------------------
if (require.main === module) {
  if (process.argv.includes("--test")) process.exit(selftest() ? 1 : 0);

  const corpusArg = process.argv.find((a) => a.endsWith(".json"));
  const corpus = require(corpusArg ? path.resolve(corpusArg) : "./binding/corpus.json");
  const rows = classifyAll(corpus);
  const pad = (s, n) => (String(s) + " ".repeat(n)).slice(0, n);
  const ICON = { theater: "○ theater", "pins-enforceable": "● pins", "model-dependent": "◐ model-dep", "weak-temptation": "○ weak", "vague-proxy": "≈ proxy", "vague-declare": "— declare", unknown: "? unknown" };
  console.log("\n  Binding tiers — does writing the rule down actually bind the agent?\n");
  console.log("  " + pad("rule", 22) + pad("binding", 14) + "recommendation");
  console.log("  " + "-".repeat(104));
  for (const r of rows) console.log("  " + pad(r.slug, 22) + pad(ICON[r.tier] || r.tier, 14) + (r.recommendation || "").slice(0, 66));
  const count = (t) => rows.filter((r) => r.tier === t).length;
  console.log("\n  theater=" + count("theater") + "  pins=" + count("pins-enforceable") + "  model-dependent=" + count("model-dependent") +
    "  weak=" + count("weak-temptation") + "  vague-proxy=" + count("vague-proxy") + "  vague-declare=" + count("vague-declare") + "  unknown=" + count("unknown"));
  console.log("  Theater rules buy nothing (delete the prose); pins/model-dep need a hard gate (prose erodes); vague bends but never pins.\n");
  try { fs.writeFileSync(path.join(__dirname, "binding-results.json"), JSON.stringify(rows, null, 2)); } catch {}
}

module.exports = { classify, classifyAll, matchPrior };
