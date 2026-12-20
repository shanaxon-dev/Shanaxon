# SHANAXON v6.1.1 — PROVIDER VALIDATION REPORT

> [!IMPORTANT]
> **MOCK MODE NOTICE**: This run used simulated LLM provider responses because no API key was supplied. Response content and billing totals are synthetic; token counts are produced by Shanaxon's local heuristic token estimator, not provider usage headers or a BPE tokenizer. Pricing uses the local model pricing table and should be treated as an illustration only.

## Experiment Comparison Summary

| Metric Dimension | Baseline LLM Call | Shanaxon Optimized Call | Variance / Savings |
|---|---|---|---|
| **Total Test Tasks** | 50 tasks | 50 tasks | — |
| **Provider / Model** | `mock` / `gpt-4o-mini` | `mock` / `gpt-4o-mini` | — |
| **Input Tokens** | 101,856 tokens | 87,326 tokens | **-14,530 tokens** (14.27%) |
| **Model API Bill** | $0.019411 | $0.016621 | -$0.002790 |
| **Optimizer Overhead** | $0.000000 | $0.000444 | +$0.000444 |
| **Estimated Total User Spend** | $0.019411 | **$0.017065** | **Net Savings: $0.002346** (12.09%) |
| **Keyword-Match Quality Proxy** | Baseline reference | **100%** maintained proxy threshold | Local keyword check, not a human or LLM answer-quality score |
| **Task Success Rate** | Baseline ground truth | **72%** | Net estimated savings > 0 and keyword proxy maintained |

---

## Decision Diagnostic & Optimization Rate Audit

- **Total Tasks Analyzed**: 50
- **Optimized (OPTIMIZE)**: **36 tasks** (72%)
- **Fell Back to Baseline (FALLBACK_BASELINE)**: **14 tasks**
- **Skipped at Preflight (SKIP_TOO_SMALL)**: **0 tasks**

### Decision Reason Breakdown
- `SAVINGS_ACCEPTED`: **36 tasks**
- `OPTIMIZATION_OVERHEAD_TOO_HIGH`: **5 tasks**
- `NO_MEANINGFUL_SAVINGS`: **9 tasks**

### Context Size Distribution
- **Under 150 Tokens**: 0 tasks (Preflight floor skipped)
- **150 to 500 Tokens**: 0 tasks
- **500 to 2,000 Tokens**: 33 tasks
- **Over 2,000 Tokens**: 17 tasks

### Fallback Reasons Breakdown
- **Quality Risk Floor Failed**: 0 tasks
- **No Meaningful Net Savings**: 9 tasks
- **Optimizer Overhead Exceeded Savings**: 5 tasks
- **Baseline Already Optimal**: 0 tasks

---

## Systematic Diagnostic Recommendations

- 5 tasks were rejected because optimizer wall-clock overhead ($0.001/sec) exceeded projected token savings. Consider caching AST trees for repeat files.
- 9 tasks fell below the economic gate's default minimum savings thresholds ($0.00001 and 1% by default, or the configured SHANAXON_MIN_SAVINGS_* values). On low-cost models like gpt-4o-mini, larger context sizes or higher compression yield are required for net estimated financial savings.
- Optimization rate is strong (72%). The Economic Gate safely accepted high-yield candidates.

---

## Detailed Task Results (First 15 Tasks)

| Task ID | Workload | Baseline Tokens | Shanaxon Tokens | Decision | Reason | Net Savings ($) |
|---|---|---|---|---|---|---|
| `ELIGIBLE_TASK_001` | code_medium | 773 | 373 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000061 |
| `ELIGIBLE_TASK_002` | code_large | 13459 | 12448 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000075 |
| `ELIGIBLE_TASK_003` | code_medium | 706 | 706 | `FALLBACK_BASELINE` | `OPTIMIZATION_OVERHEAD_TOO_HIGH` | $0.000000 |
| `ELIGIBLE_TASK_004` | code_large | 2303 | 2303 | `FALLBACK_BASELINE` | `NO_MEANINGFUL_SAVINGS` | $0.000000 |
| `ELIGIBLE_TASK_005` | code_medium | 962 | 730 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000034 |
| `ELIGIBLE_TASK_006` | code_medium | 1427 | 1427 | `FALLBACK_BASELINE` | `OPTIMIZATION_OVERHEAD_TOO_HIGH` | $0.000000 |
| `ELIGIBLE_TASK_007` | code_large | 2536 | 1035 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000282 |
| `ELIGIBLE_TASK_008` | code_medium | 1533 | 1533 | `FALLBACK_BASELINE` | `NO_MEANINGFUL_SAVINGS` | $0.000000 |
| `ELIGIBLE_TASK_009` | code_medium | 964 | 830 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000022 |
| `ELIGIBLE_TASK_010` | code_large | 3987 | 3325 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000101 |
| `ELIGIBLE_TASK_011` | code_medium | 1844 | 1588 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000042 |
| `ELIGIBLE_TASK_012` | code_large | 2225 | 2023 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000032 |
| `ELIGIBLE_TASK_013` | code_medium | 640 | 640 | `FALLBACK_BASELINE` | `NO_MEANINGFUL_SAVINGS` | $0.000000 |
| `ELIGIBLE_TASK_014` | code_medium | 996 | 660 | `OPTIMIZE` | `SAVINGS_ACCEPTED` | $0.000062 |
| `ELIGIBLE_TASK_015` | code_medium | 959 | 959 | `FALLBACK_BASELINE` | `NO_MEANINGFUL_SAVINGS` | $0.000000 |

---

## Limitations

- This run is a validation harness over local workspace tasks, not a controlled study of downstream agent answer quality.
- Token savings and costs depend on Shanaxon's local heuristic estimator and the configured/estimated optimizer overhead rate.
- In mock mode no real provider is contacted and the simulated responses cannot establish real-world billing or answer quality.

*Report generated automatically by Shanaxon ProviderValidationReporter v6.1.1 on 2026-12-20T15:09:07.627Z.*
