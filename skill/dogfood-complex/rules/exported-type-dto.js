module.exports = { meta:{type:"suggestion",schema:[],docs:{description:"Exported types must end in DTO"},messages:{x:"Exported type '{{n}}' must end in 'DTO'."}},
  create(c){ const bad=n=>!/DTO$/.test(n);
    return { "ExportNamedDeclaration > TSInterfaceDeclaration"(nd){ if(nd.id&&bad(nd.id.name)) c.report({node:nd.id,messageId:"x",data:{n:nd.id.name}}); },
             "ExportNamedDeclaration > TSTypeAliasDeclaration"(nd){ if(nd.id&&bad(nd.id.name)) c.report({node:nd.id,messageId:"x",data:{n:nd.id.name}}); } }; } };
