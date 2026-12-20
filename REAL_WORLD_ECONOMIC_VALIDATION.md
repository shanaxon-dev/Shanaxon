# SHANAXON v6.1.1 — LOCAL CORPUS ECONOMIC & QUALITY VALIDATION REPORT

## Executive Summary Table

| Core Validation Dimension | Measured Result (This Run) | Interpretation |
|---|---|---|
| **Total Validation Corpus Tasks** | 200 (94 local snapshots, 106 synthetic fixtures) | Local/generated corpus, not upstream pinned repositories |
| **Question 1: Token Reduction** | 149 tasks reduced estimated tokens (25.96% average among reduced tasks) | Based on local heuristic token estimator |
| **Question 2: Quality Retention** | 100% passed deterministic quality checks | Structural/overlap signals only; no LLM judge |
| **Question 3: Estimated Total Cost** | **$0.151022 estimated net savings** (10.51% vs baseline estimate) | Configurable pricing/overhead estimates, not provider invoices |
| **Baseline Estimated Model Cost** | $1.437111 | Pricing table + heuristic token counts |
| **Shanaxon Estimated Total Spend** | $1.286089 (Model: $1.285682, Overhead: $0.000407) | Includes estimated optimizer overhead |
| **Abstentions** | 51 tasks fell back or skipped | Gate emitted `DO NOT OPTIMIZE` / preflight skip |
| **False Optimization Count** | 0 tasks | Optimized candidate failed quality floor |
| **Isolated Evaluation API Cost** | $0 (`evaluationCostUsd`) | No external API judge is invoked |

---

## Evaluation of the 3 Validation Questions (Local Evidence)

### Question 1: Did Shanaxon reduce estimated tokens?
- For this run, **149 of 200** tasks had lower estimated input tokens after optimization.
- Average reduction among those tasks was **25.96%** using Shanaxon's local heuristic token estimator.
- Tasks that skipped preflight or correctly fell back to baseline remain at baseline token counts.

### Question 2: Did Shanaxon maintain structural quality?
- **200 of 200** tasks (100%) passed the configured deterministic quality checks.
- **0** optimized tasks failed the quality floor.
- These checks measure structural/signature/comment/overlap retention, not downstream answer correctness.

### Question 3: Did Shanaxon reduce estimated total cost?
- Baseline estimated spend across the corpus: **$1.437111**
- Shanaxon estimated spend (model estimate + optimizer overhead estimate): **$1.286089**
- **Estimated net savings: $0.151022** (10.51% of baseline estimate)
- Where token reduction would produce non-positive estimated savings or quality loss, the gate fell back to baseline (51 abstentions/skips).

---

## Provenance & Reproducibility

Local workspace snapshots and self-contained synthetic fixtures only. The corpus nominally allocates 120 tasks to the local bucket and 80 to multi-language synthetic fixtures; local bucket slots not filled by eligible workspace files are filled with synthetic minimal/adversarial fixtures, so actual snapshot/synthetic ratios are computed from task provenance. No upstream repositories are pinned, and commitSha values are descriptive local labels rather than external Git commit hashes.

| Provenance Type | Task Count | Source |
|---|---|---|
| Local workspace snapshot | 94 | TypeScript files scanned from this workspace `src/` at corpus build time |
| Synthetic fixture | 106 | Self-contained snippets generated locally by `CorpusBuilder` |

- Corpus version: `1.1.0`
- Report run date: `2026-12-20T15:08:58.424Z`

---

## Limitations & Conclusion

- This report is a **local validation harness result**, not a live-provider or third-party benchmark. It does not establish exact provider token counts, real invoice savings, or general answer-quality improvements.
- No external LLM judge is used; `evaluationCostUsd` is $0 because evaluation is deterministic/local.
- Token counts come from a local heuristic estimator and costs come from a local pricing table plus an estimated optimizer overhead rate.
- Within those limits, the run shows whether the optimizer's gating logic reduced estimated context cost while preserving the deterministic structural quality checks on this corpus.
