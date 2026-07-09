// Synthesized from R4: "Every Redux action `type` constant must be SCREAMING_SNAKE_CASE."
//
// Scope decision (documented, not hidden): a bare `type` property appears in many non-Redux
// object shapes (e.g. `{ type: 'circle' }`), so flagging every object with a `type` key would
// misfire on intent. This rule only fires when the object literal looks like a Redux action,
// via two independent syntactic signals:
//   (a) the object has a sibling `payload` property (Flux Standard Action shape), or
//   (b) the object is passed directly to a call named/ending in `dispatch(...)` or `x.dispatch(...)`.
// It only checks the `type` property when its value is a string Literal (not an Identifier
// reference to a separately-declared constant — see honesty notes in the report).
const SCREAMING_SNAKE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

function isDispatchCall(node) {
  if (!node || node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (callee.type === "Identifier") return callee.name === "dispatch";
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
    return callee.property.name === "dispatch";
  }
  return false;
}

function isReduxActionObject(objectExpr) {
  const hasPayloadSibling = objectExpr.properties.some(
    (p) => p.type === "Property" && !p.computed && p.key.type === "Identifier" && p.key.name === "payload"
  );
  if (hasPayloadSibling) return true;

  const parent = objectExpr.parent;
  if (parent && parent.type === "CallExpression" && isDispatchCall(parent) && parent.arguments[0] === objectExpr) {
    return true;
  }
  return false;
}

module.exports = {
  meta: {
    type: "suggestion",
    docs: { description: "Require Redux action `type` string literals to be SCREAMING_SNAKE_CASE" },
    schema: [],
    messages: {
      badCase: "Redux action type '{{value}}' must be SCREAMING_SNAKE_CASE (e.g. '{{suggestion}}')."
    }
  },
  create(context) {
    return {
      "Property[key.name='type']"(node) {
        if (node.computed) return;
        if (node.value.type !== "Literal" || typeof node.value.value !== "string") return;
        const objectExpr = node.parent;
        if (!objectExpr || objectExpr.type !== "ObjectExpression") return;
        if (!isReduxActionObject(objectExpr)) return;

        const value = node.value.value;
        if (!SCREAMING_SNAKE.test(value)) {
          const suggestion = value
            .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
            .replace(/[^A-Za-z0-9]+/g, "_")
            .toUpperCase();
          context.report({ node: node.value, messageId: "badCase", data: { value, suggestion } });
        }
      }
    };
  }
};
