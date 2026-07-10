---
title: "Ревью Sonnet-догфуда скилла claude-md-lint (2026-07-09)"
created: 2026-07-09
tags: [skill, dogfood, sonnet, review, rule-compiler]
lang: ru
---

# Sonnet исполнил скилл end-to-end — ревью (Opus)

Свежий **Sonnet-субагент** прочитал `SKILL.md` + `catalog/rule-map.json`, обработал 8-правильный
`dogfood-sonnet/CLAUDE.md`, для синтеза реально написал правило+тест и прогнал через RuleTester.
Независимо перепроверил его гейт (мой RuleTester): **PASS 6 valid / 4 invalid** — подтверждено.

## Итог прогона (Sonnet)
7/8 правил enforce (score >5), 1 declare. Только 1 потребовало синтеза, и оно прошло гейт.

| правило | score | маршрут |
|---|--:|---|
| no console.* | 9 | MAP `no-console` |
| avoid any | 9 | MAP `no-explicit-any` |
| no eslint-disable | 9 | MAP `eslint-comments/no-use` + `noInlineConfig` |
| Redux action type = SCREAMING_SNAKE | 6 | **SYNTH → гейт PASS** |
| domain ↛ infra | 6 | MAP `no-restricted-imports` (files-scoped) |
| no hardcoded secrets | 6 | MAP `no-secrets` |
| single-responsibility | 3 | **DECLARE** |
| prefer early returns | 6 | MAP `no-else-return` + `max-depth` |

## Что дал догфуд (сильно)
1. **Скилл работает на более дешёвой модели** — Sonnet исполнил добросовестно, скоры разумные, гейт реально прогнал.
2. **Тонкое суждение, не механика:** R4 он оценил на **6, а не 8**, сам заметив scope-проблему (`type` есть у
   тьмы не-Redux объектов → наивное правило over-fires → нужна эвристика dispatch/payload), и **задокументировал
   предел** синтезированного правила (не ловит `const addTodo='ADD_TODO'` без dispatch). Честно.
3. **R7 → DECLARE** без advisory-proxy: даже `max-lines-per-function` смешал бы размер с ответственностью → не стал.
4. **R8 → комбинация двух готовых правил** (`no-else-return`+`max-depth`) как прокси интента. Умно.
5. **Поймал инконсистентность в НАШИХ артефактах:** старый `prototype/generated/no-hardcoded-secret.js`
   (custom synth, leaky) vs каталог (MAP→`no-secrets`) — противоречат. **Каталог выигрывает** для реального
   использования; синтез-правило остаётся только как pedagogical leaky-пример в §5.2 soundness. Валидирует пивот map-first.

## Доработки скилла (внесены в SKILL.md)
- **MAP может быть комбинацией** правил или **files-scoped override** (R8, R5).
- **DIVERGENCE только против существующего конфига**; greenfield = просто enable (Sonnet верно не выдумал divergence).
- **Output включает список зависимостей** (плагины) — конфиг, ссылающийся на неустановленный плагин, ≠ энфорсмент.
- **Синтез-правило документирует свой scope/предел** в шапке (что НЕ ловит) + это отражается в score.

## Вывод
Скилл — годный распространяемый артефакт: чужая (Sonnet) модель исполнила его корректно и с честным суждением.
Догфуд отвечает на «чего не хватает» — 4 доработки внесены, крупных дыр нет. Файлы прогона:
`rules/redux-action-type-case.js`(+`.test.js`), `run-gate.js`, `eslint.config.js`.
</content>
