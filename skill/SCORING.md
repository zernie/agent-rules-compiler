---
title: "Feasibility-scoring (1-10) в действии — на правилах демо+crux (2026-07-09)"
created: 2026-07-09
tags: [skill, scoring, rule-compiler]
lang: ru
---

# Скоринг feasibility (1-10) → маршрутизация

Шаг 2 скилла: сначала оценка «насколько sound детерминистик-проверка ловит ИНТЕНТ правила», потом маршрут.
**>5 → enforce (map/synthesize + гейт) · ≤5 → declare/advisory.** Скор — pre-filter; гейт — post-check.

| правило | score | обоснование (1 строка) | маршрут | итог |
|---|--:|---|---|---|
| no `console.log` | 10 | чисто синтаксис, готовое правило | MAP `no-console` | enforce |
| no `debugger` | 10 | готовое `no-debugger` | MAP | enforce |
| no `any` (без оговорки) | 9 | `TSAnyKeyword`, готовое | MAP `no-explicit-any` | enforce |
| no `new Octokit()` | 9 | crisp selector | SYNTH → **гейт PASS** | enforce |
| no `as any` | 8 | `TSAsExpression>TSAnyKeyword` | SYNTH → **гейт PASS** | enforce |
| exported types → `DTO` | 8 | произвольный, но чёткий нейминг | SYNTH → **гейт PASS** | enforce |
| exported handlers → `route` | 8 | чёткий нейминг | SYNTH → **гейт PASS** | enforce |
| no eslint-disable | 8 | reuse надёжен (наш синтез leaky) | MAP `eslint-comments/no-use`+`noInlineConfig` | enforce |
| no hardcoded secrets | 7 | reuse-плагин надёжен | MAP `no-secrets` | enforce |
| core ↛ adapters | 6 | mechanizable, но нужен path/zone-конфиг | MAP `boundaries` (или SYNTH via filename, гейт PASS) | enforce (reuse предпочт.) |
| **no `any` unless genuinely anything** | **5** | база линтуема, но «genuinely anything» не судимо | **DECLARE** (map базу + «исключения→review») | advisory |
| parse-don't-validate (истинная гарантия) | 3 | синтаксический прокси даёт FP/FN на интенте | **DECLARE** | prose/review |
| prefer composition | 2 | наивный `extends`-флаг флажит легитимное (crux-демо) | **DECLARE** | prose/review |
| self-documenting code | 1 | полностью семантика | **DECLARE** | prose/review |

## Распределение (осторожно — маленькая/смещённая выборка, НЕ обобщать)
14 правил: **10 score >5 → enforce** (6 MAP / 4 SYNTH, все синтез прошли гейт), **4 score ≤5 → declare**.
Порог у 5 чисто отделяет conditional/семантику. Это мини-иллюстрация distribution, что в статье станет
честными X%/Y%/Z% после широкого случайного майнинга (не на этих подобранных правилах).

## Почему скор ≠ гейт (оба нужны)
- **Скор (pre-filter):** не тратить синтез на безнадёжное (семантику ≤5 сразу в declare).
- **Гейт (post-check):** даже >5 правило синтезируется и гоняется через свой intent-тест; провал → downgrade
  в declare. «prefer composition» показал: высокий *наивный* скор + прошедший само-тест ≠ верное правило →
  поэтому скор должен мерить intent-soundness, а финально решает гейт + человек.
</content>
