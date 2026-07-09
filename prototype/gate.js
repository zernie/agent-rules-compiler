const { RuleTester } = require("eslint");
const fs = require("fs");
const path = require("path");
const corpus = require("./rules/corpus.json");

function runGate() {
  const results = [];
  for (const entry of corpus) {
    if (!entry.mechanizable) {
      results.push({ id: entry.id, slug: entry.slug, status: "not-mechanizable", note: "semantic rule; no checker synthesized" });
      continue;
    }
    const stPath = path.join(__dirname, "selftest", entry.slug + ".js");
    if (!fs.existsSync(stPath)) { results.push({ id: entry.id, slug: entry.slug, status: "no-selftest", note: "missing self-test" }); continue; }
    const st = require(stPath);
    const tester = new RuleTester({ languageOptions: st.languageOptions || { ecmaVersion: 2022, sourceType: "module" } });
    try {
      tester.run(st.name, st.rule, { valid: st.valid || [], invalid: st.invalid || [] });
      results.push({ id: entry.id, slug: entry.slug, status: "kept", note: "passed self-test" });
    } catch (e) {
      results.push({ id: entry.id, slug: entry.slug, status: "abstain", note: "FAILED self-test: " + String(e.message).split("\n")[0].slice(0, 120) });
    }
  }
  return results;
}

if (require.main === module) {
  const results = runGate();
  const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
  console.log("\n  id   " + pad("rule", 22) + pad("status", 18) + "note");
  console.log("  " + "-".repeat(78));
  for (const r of results) console.log("  " + pad(r.id, 5) + pad(r.slug, 22) + pad(r.status, 18) + r.note);
  const mech = results.filter(r => r.status === "kept" || r.status === "abstain").length;
  const kept = results.filter(r => r.status === "kept").length;
  const abstain = results.filter(r => r.status === "abstain").length;
  const semantic = results.filter(r => r.status === "not-mechanizable").length;
  console.log("\n  corpus=" + results.length + "  mechanizable=" + mech + "  kept=" + kept + "  abstain=" + abstain + "  not-mechanizable=" + semantic);
  console.log("  coverage (kept / total) = " + (100 * kept / results.length).toFixed(0) + "%   trust-gate rejected " + abstain + " unsound checker(s)\n");
  fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify(results, null, 2));
}
module.exports = { runGate };
