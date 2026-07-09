module.exports = { meta:{type:"problem",schema:[],docs:{description:"Ban direct new Octokit()"},messages:{x:"Do not instantiate Octokit directly; use the shared client."}},
  create(c){ return { "NewExpression[callee.name='Octokit']"(n){ c.report({node:n,messageId:"x"}); } }; } };
