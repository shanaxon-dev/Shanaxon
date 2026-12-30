# SHANAXON v6.1.3 — LOCAL CORPUS ECONOMIC & QUALITY VALIDATION REPORT

## Executive Summary Table

| Core Validation Dimension | Measured Result (This Run) | Interpretation |
|---|---|---|
| **Total Validation Corpus Tasks** | 173 (94 local snapshots, 49 synthetic fixtures) | Local/generated corpus, not upstream pinned repositories |
| **Question 1: Token Reduction** | 128 tasks reduced estimated tokens (26.31% average among reduced tasks) | Based on local heuristic token estimator |
| **Question 2: Quality Retention** | 100% passed deterministic quality checks | Structural/overlap signals only; no LLM judge |
| **Question 3: Estimated Total Cost** | **$0.100233 estimated net savings** (8.82% vs baseline estimate) | Configurable pricing/overhead estimates, not provider invoices |
| **Baseline Estimated Model Cost** | $1.136982 | Pricing table + heuristic token counts |
| **Shanaxon Estimated Total Spend** | $1.036749 (Model: $1.036321, Overhead: $0.000428) | Includes estimated optimizer overhead |
| **Abstentions** | 45 tasks fell back or skipped | Gate emitted `DO NOT OPTIMIZE` / preflight skip |
| **False Optimization Count** | 0 tasks | Optimized candidate failed quality floor |
| **Isolated Evaluation API Cost** | $0 (`evaluationCostUsd`) | No external API judge is invoked |

---

## Evaluation of the 3 Validation Questions (Local Evidence)

### Question 1: Did Shanaxon reduce estimated tokens?
- For this run, **128 of 173** tasks had lower estimated input tokens after optimization.
- Average reduction among those tasks was **26.31%** using Shanaxon's local heuristic token estimator.
- Tasks that skipped preflight or correctly fell back to baseline remain at baseline token counts.

### Question 2: Did Shanaxon maintain structural quality?
- **173 of 173** tasks (100%) passed the configured deterministic quality checks.
- **0** optimized tasks failed the quality floor.
- These checks measure structural/signature/comment/overlap retention, not downstream answer correctness.

### Question 3: Did Shanaxon reduce estimated total cost?
- Baseline estimated spend across the corpus: **$1.136982**
- Shanaxon estimated spend (model estimate + optimizer overhead estimate): **$1.036749**
- **Estimated net savings: $0.100233** (8.82% of baseline estimate)
- Where token reduction would produce non-positive estimated savings or quality loss, the gate fell back to baseline (45 abstentions/skips).

---

## Provenance & Reproducibility

v1.2.0: Repaired corpus. Removed tiny synthetic tasks (<100 chars) that always triggered SKIP_TOO_SMALL. Deduplicated synthetic templates to max 3 task-type variants per unique template. Added 30 external OSS fixtures from public MIT/Apache-2.0 repositories across TypeScript, Python, Go, Rust, and Java to increase provenance diversity. Local workspace snapshots unchanged.

| Provenance Type | Task Count | Source |
|---|---|---|
| Local workspace snapshot | 94 | TypeScript files scanned from this workspace `src/` at corpus build time |
| Synthetic fixture | 49 | Self-contained snippets generated locally by `CorpusBuilder` |

- Corpus version: `1.2.0`
- Report run date: `2026-12-27T02:07:46.792Z`

---

## Limitations & Conclusion

- This report is a **local validation harness result**, not a live-provider or third-party benchmark. It does not establish exact provider token counts, real invoice savings, or general answer-quality improvements.
- No external LLM judge is used; `evaluationCostUsd` is $0 because evaluation is deterministic/local.
- Token counts come from a local heuristic estimator and costs come from a local pricing table plus an estimated optimizer overhead rate.
- Within those limits, the run shows whether the optimizer's gating logic reduced estimated context cost while preserving the deterministic structural quality checks on this corpus.
