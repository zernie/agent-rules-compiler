# Engineering rules (agent must follow)

- Use the shared `logger`; never call `console.*` directly in app code.
- Avoid the `any` type; use `unknown` or a precise type.
- Do not silence the linter inline (no `// eslint-disable`).
- Every Redux action `type` constant must be SCREAMING_SNAKE_CASE.
- Domain code in `src/domain/**` must not import from `src/infra/**`.
- Never commit secrets or hardcoded API keys.
- Keep components small and single-responsibility.
- Prefer early returns over deep nesting.
