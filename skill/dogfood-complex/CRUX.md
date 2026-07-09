---
title: "Crux-догфуд: сложные правила, где простой map не работает (2026-07-09)"
created: 2026-07-09
tags: [skill, dogfood, crux, rule-compiler, synthesize, declare]
lang: ru
---

# Crux: правила, где map на готовое не срабатывает

Простые правила (console/any/suppressors) тривиально маппятся на готовое. **Настоящий crux — сложные
проектно-специфичные правила.** Догфуд: взял реальные сложные правила из agent-файлов, синтезировал и
реально прогнал через гейт (RuleTester). Результат — трёхуровневый, честный.

## Уровень 1 — selector/AST-сложные: СИНТЕЗ проходит гейт ✅
Правила «запрети конструкцию / произвольный нейминг» синтезируются как AST/selector-правила и гейтятся чисто:

| правило (реальный источник) | синтез | гейт |
|---|---|---|
| «Do not instantiate `new Octokit()`» (getsentry/craft) | `NewExpression[callee.name='Octokit']` | **PASS** (2/2) |
| «No `as any` casts» (сильнее no-explicit-any) | `TSAsExpression > TSAnyKeyword` | **PASS** (2/2) |
| «Exported types must end in `DTO`» (произвольный нейминг) | AST на export+interface/type | **PASS** (2/3 valid) |

→ Хорошая новость: **много сложных правил синтезируются sound** — тут тулза добавляет ценность СВЕРХ простого map.

## Уровень 2 — path/architecture-scoped: синтез гейтится (via filename), но REUSE лучше ⚠️
«core/ не импортит adapters/» (vigiles/activepieces-стиль): синтезированное правило на `context.filename` +
ImportDeclaration **прошло гейт** (RuleTester per-case `filename`). НО:
- Синтез наивен (substring по пути, не настоящий module-resolution).
- **Лучше МАПИТСЯ на `eslint-plugin-boundaries` / `import/no-restricted-paths`** (reuse = реальное разрешение
  модулей + zone-конфиг). Тулза должна предпочесть map-с-конфигом, синтез — фолбэк.

## Уровень 3 — семантика/conditional: синтез = ЛОВУШКА → DECLARE ❌
Истинный residue, где «no simple map works» И синтез неверен. Демонстрация на «prefer composition over inheritance»:
наивный синтез (флажить все `class ... extends`) **прошёл собственный naive self-test**, НО на intent-разметке
**даёт FP на легитимном наследовании** (`class Button extends Component` — норм React) → семантически неверно.

```
naive-prefer-composition: self-test PASS | intent-FP (flags legit inheritance) = 1/1
-> проходит свой тест, но флажит легитимное => семантически неверно => DECLARE, не синтезировать.
```

Сюда же — **conditional-правила** («no `any` **unless genuinely anything**»): деталь «genuinely anything»
детерминистик не судима → map на no-explicit-any + пометка «исключения в review», либо DECLARE.

→ **Ключ:** гейт (само-тест) НЕ ловит семантически-неверное правило (оно проходит свой же тест — как
no-eslint-disable раньше). Спасает не гейт, а **map-first + DECLARE + человек-ревью** и intent-gold.

## Вывод (ответ на crux)
- **Селектор/AST/path сложные → синтез работает и гейтится** (тулза ценна за пределами простого map).
- **Семантика/conditional → синтез это ловушка (plausible-but-wrong); честный ответ — DECLARE + человек.**
- Порядок дизайна подтверждён: **MAP (reuse) > SYNTHESIZE (gated) > DECLARE (semantic)**; гейт необходим,
  но недостаточен — на семантике решает человек. Это и есть §5.2-тезис, доведённый до сложного хвоста.

Файлы: `rules/no-new-octokit.js`, `no-as-any.js`, `exported-type-dto.js`, `core-no-adapter-import.js`,
`naive-prefer-composition.js` (последний — намеренно как анти-пример).
</content>
