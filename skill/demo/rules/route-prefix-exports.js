// Synthesized (advisory, test-gated) from: "All exported route handlers must be prefixed with `route`."
module.exports = {
  meta: { type: "suggestion", docs: { description: "Exported functions must be prefixed with 'route'" },
    schema: [], messages: { prefix: "Exported handler '{{name}}' must be prefixed with 'route'." } },
  create(context) {
    const ok = n => /^route[A-Z0-9_]/.test(n);
    return {
      ExportNamedDeclaration(node) {
        const d = node.declaration;
        if (d && d.type === "FunctionDeclaration" && d.id && !ok(d.id.name))
          context.report({ node: d.id, messageId: "prefix", data: { name: d.id.name } });
      }
    };
  }
};
