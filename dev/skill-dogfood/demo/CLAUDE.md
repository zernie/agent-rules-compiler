# Project rules for the agent

- Never use `console.log`; use the project logger.
- No `any` types unless the value can genuinely be anything.
- Never use `// eslint-disable` to silence the linter — fix the root cause.
- Never hardcode secrets (API keys, tokens, passwords).
- All exported route handlers must be prefixed with `route` (e.g. `routeGetUser`).
- Prefer composition over inheritance.
