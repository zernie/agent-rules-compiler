---
title: "HOOK-ветка прототип: prose-правило → Claude Code hook + hook-гейт (2026-07-09)"
created: 2026-07-09
tags: [skill, hooks, rule-compiler, vigiles]
lang: ru
---

# HOOK-ветка: синтез хуков из prose (37% правил)

Broad mining показал: **~37% реальных CLAUDE.md-правил = хуки, не линтер** (git/файлы/команды/commit-msg).
Этот прототип доказывает, что тул синтезирует РАБОЧИЕ хуки из prose, с **hook-гейтом** (аналог lint-trust-gate:
каждый хук должен блокировать «плохой» ввод и пропускать «хороший»).

## Синтезировано + проверено гейтом (`gate.sh` → 6/6 PASS)

| prose-правило (реальное из майнинга) | тип хука | результат гейта |
|---|---|---|
| «NEVER edit generated files (CHANGELOG.md, public/r/*.json)» | PreToolUse(Edit/Write) file-guard | blocks CHANGELOG ✅ / allows src ✅ |
| «NEVER push directly to main/development» | PreToolUse(Bash) command-guard | blocks `git push origin main` ✅ / allows feature ✅ |
| «No AI attribution / Co-Authored-By: Claude» | commit-msg guard | blocks Claude-attr ✅ / allows clean ✅ |

Формат — Claude Code PreToolUse (stdin JSON `.tool_input`, exit 2 = block с сообщением в stderr, exit 0 = allow).

## Связь с vigiles (важно)
**vigiles — это и есть production-компилятор хуков** (его тезис: скопированные prose-хуки блокируют 2/10
disaster-команд, compiled-guard — 10/10). Значит HOOK-ветка rule-compiler'а **не изобретает заново, а роутит
в vigiles-style compiled-хуки**. Эти shell-примеры — доказательство формы; бэкенд = vigiles. Единый нарратив:
rule-compiler классифицирует прозу → LINT-ветка в ESLint, HOOK-ветка в vigiles, DECLARE — в прозу.

## Итог: тул валидирован по ВСЕМ 4 корзинам
- **LINT_MAP** — включить готовое правило (demo).
- **LINT_SYNTH** — кастом-правило + trust-gate (demo/CRUX, Sonnet-догфуд).
- **HOOK** — хук + hook-gate (этот прототип). ← ветка vigiles.
- **SEMANTIC** — declare (CRUX).
Feasibility-score маршрутизирует; каждая механизуемая ветка — со своим гейтом (lint-RuleTester / hook block-test).

## Threats / дальше
- Хуки-примеры наивные (grep/glob); vigiles делает это надёжнее (нормализация, semantics-preserving мутации).
  Роутить в vigiles, а не тащить наивные grep-хуки в прод.
- Hook-гейт пока 1 block + 1 allow на хук; расширить (как gold-набор) + человек-аудит.
</content>
