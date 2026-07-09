module.exports = { meta:{type:"problem",schema:[],docs:{description:"Ban `as any` casts"},messages:{x:"Do not cast to `any`."}},
  create(c){ return { "TSAsExpression > TSAnyKeyword"(n){ c.report({node:n,messageId:"x"}); } }; } };
