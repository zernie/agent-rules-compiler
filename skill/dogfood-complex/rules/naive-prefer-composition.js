// NAIVE synthesis of a SEMANTIC rule "prefer composition over inheritance" -> flags ALL class extends.
// Included to show it is SEMANTICALLY WRONG even if it passes a naive self-test -> must DECLARE, not ship.
module.exports = { meta:{type:"suggestion",schema:[],docs:{description:"prefer composition (naive)"},messages:{x:"Prefer composition over inheritance."}},
  create(c){ return { "ClassDeclaration[superClass]"(n){ c.report({node:n,messageId:"x"}); } }; } };
