// Independent test set for redux-action-type-case.js (rule R4).
// Written independently of the rule's implementation reasoning: exercises the two
// detection signals (payload sibling, dispatch-call argument) plus explicit
// non-Redux `type` shapes that must NOT be flagged (proving no misfire on intent).
module.exports = {
  name: "redux-action-type-case",
  rule: require("./redux-action-type-case"),
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
  valid: [
    // already SCREAMING_SNAKE_CASE, payload sibling
    "dispatch({ type: 'ADD_TODO', payload: x });",
    // already SCREAMING_SNAKE_CASE, dispatch member call
    "store.dispatch({ type: 'REMOVE_TODO' });",
    // single-word type is trivially SCREAMING_SNAKE
    "dispatch({ type: 'RESET', payload: null });",
    // non-Redux object with a `type` key: no payload sibling, not a dispatch call -> must not be flagged
    "const shape = { type: 'circle', radius: 5 };",
    // `type` used as a discriminant switch value outside an object literal -> rule doesn't apply
    "function reducer(state, action) { switch (action.type) { case 'ADD_TODO': return state; default: return state; } }",
    // type via identifier reference (not a string literal) -> out of scope for this checker
    "dispatch({ type: ADD_TODO, payload: x });"
  ],
  invalid: [
    {
      code: "dispatch({ type: 'addTodo', payload: x });",
      errors: [{ messageId: "badCase" }]
    },
    {
      code: "store.dispatch({ type: 'removeTodo' });",
      errors: [{ messageId: "badCase" }]
    },
    {
      code: "dispatch({ type: 'Add_Todo', payload: {} });",
      errors: [{ messageId: "badCase" }]
    },
    {
      code: "reduxStore.dispatch({ type: 'toggleTodo', payload: id });",
      errors: [{ messageId: "badCase" }]
    }
  ]
};
