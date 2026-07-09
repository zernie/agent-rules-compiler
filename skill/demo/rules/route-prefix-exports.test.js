module.exports = {
  name: "route-prefix-exports",
  rule: require("./route-prefix-exports"),
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
  valid: ["export function routeGetUser() {}", "function getUser() {}"],
  invalid: [{ code: "export function getUser() {}", errors: [{ messageId: "prefix" }] }]
};
