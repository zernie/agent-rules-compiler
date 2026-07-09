// Path-scoped: files under src/core/ must not import from src/adapters/.
// NOTE: better MAPPED to eslint-plugin-boundaries / import/no-restricted-paths (reuse);
// synthesized here only to test whether the trust-gate can cover path-dependent rules.
module.exports = { meta:{type:"problem",schema:[],docs:{description:"core must not import adapter"},messages:{x:"core/ must not import from adapters/."}},
  create(c){ const f=(c.filename||c.getFilename()).replace(/\\/g,"/");
    if(!/\/core\//.test(f)) return {};
    return { ImportDeclaration(n){ if(/\/adapters\//.test(n.source.value)) c.report({node:n,messageId:"x"}); } }; } };
