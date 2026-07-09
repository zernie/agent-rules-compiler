// Trust-gate runner for the synthesized rule(s) in this directory.
// Run from /home/user/mine/idei/rule-compiler/prototype so `eslint`'s RuleTester resolves
// (eslint + @typescript-eslint/parser are installed there).
const { RuleTester } = require("eslint");
const path = require("path");

const cases = [
  path.join(__dirname, "redux-action-type-case.test.js")
];

let allPassed = true;
for (const casePath of cases) {
  const spec = require(casePath);
  const tester = new RuleTester({ languageOptions: spec.languageOptions });
  try {
    tester.run(spec.name, spec.rule, { valid: spec.valid || [], invalid: spec.invalid || [] });
    console.log(`PASS  ${spec.name}  (${(spec.valid || []).length} valid, ${(spec.invalid || []).length} invalid cases)`);
  } catch (e) {
    allPassed = false;
    console.log(`FAIL  ${spec.name}`);
    console.log("      " + String(e.message).split("\n").join("\n      "));
  }
}
process.exit(allPassed ? 0 : 1);
