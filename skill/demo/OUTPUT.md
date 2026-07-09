---
title: "claude-md-lint — демо-вывод на sample CLAUDE.md (2026-07-09)"
created: 2026-07-09
tags: [skill, demo, rule-compiler]
lang: ru
---

# Демо: скилл на `demo/CLAUDE.md` (все 3 корзины)

Вход — 6 prose-правил. Скилл (LLM один раз) разложил их: 4 MAP → готовое правило, 1 SYNTHESIZE → кастом
(прошёл гейт), 1 DECLARE → семантика. Рантайм дальше — чистый ESLint, без LLM.

## Отчёт

| # | prose-правило (verbatim) | корзина | действие |
|---|---|---|---|
| 1 | «Never use `console.log`; use the project logger.» | **MAP** | enable `no-console: "error"` |
| 2 | «No `any` types unless the value can genuinely be anything.» | **MAP** | `@typescript-eslint/no-explicit-any: "error"` — ⚠ у правила оговорка «unless genuinely anything»: строгий бан даст ложные срабатывания на легитимных `any`; веду как `error` + пометка «исключения → review» (или `warn`, выбор автора) |
| 3 | «Never use `// eslint-disable` … fix the root cause.» | **MAP** | `@eslint-community/eslint-comments`(`no-use`) + `linterOptions.noInlineConfig: true` |
| 4 | «Never hardcode secrets (API keys, tokens, passwords).» | **MAP** | `eslint-plugin-no-secrets` → `no-secrets/no-secrets: "error"` |
| 5 | «All exported route handlers must be prefixed with `route`.» | **SYNTHESIZE** | кастом-правило `route-prefix-exports` — **гейт PASS** (2 valid / 1 invalid) → KEEP (advisory, test-gated) |
| 6 | «Prefer composition over inheritance.» | **DECLARE** | семантика, детерминистик не проверяемо → держать прозой / в review |

Итог: **4 MAP · 1 SYNTHESIZE (gated) · 1 DECLARE.** Из 6 правил 5 механизуемы, из них 4 закрываются готовыми
правилами (переиспользование > синтез), 1 — кастомом под гейтом, 1 семантика честно объявлена не-энфорсимой.

## Собранный `eslint.config` (flat)

```js
import tseslint from "typescript-eslint";
import comments from "@eslint-community/eslint-plugin-eslint-comments";
import noSecrets from "eslint-plugin-no-secrets";
import routePrefix from "./rules/route-prefix-exports.js"; // synthesized (advisory, test-gated)

export default [
  {
    linterOptions: { noInlineConfig: true },                 // rule 3: ignore inline eslint-disable
    plugins: {
      "@eslint-community/eslint-comments": comments,
      "no-secrets": noSecrets,
      "rc": { rules: { "route-prefix-exports": routePrefix } }
    },
    rules: {
      "no-console": "error",                                 // rule 1 (MAP)
      "@typescript-eslint/no-explicit-any": "error",         // rule 2 (MAP; see caveat)
      "@eslint-community/eslint-comments/no-use": "error",   // rule 3 (MAP)
      "no-secrets/no-secrets": "error",                      // rule 4 (MAP)
      "rc/route-prefix-exports": "error"                     // rule 5 (SYNTHESIZE, gated)
    }
  }
];
// rule 6 ("prefer composition over inheritance") — DECLARED: keep as prose / human review.
```

## Что демо доказывает
- Скилл разложил реальные prose-правила на map / synthesize / declare и выдал **готовый детерминистик
  конфиг + одно кастом-правило, прошедшее гейт** — один прогон, ноль рантайм-LLM.
- Переиспользование доминирует (4/5 механизуемых → готовое правило), синтез — только для хвоста без готового.
- Оговорка правила №2 сохранена и честно отмечена (не усекаем прозу).

Файлы: `demo/CLAUDE.md` (вход), `demo/rules/route-prefix-exports.js` + `.test.js` (синтез, gated).
</content>
