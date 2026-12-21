import * as fs from 'fs';
import * as path from 'path';
import { AggregateValidationRunSummary } from '../validation/realWorldBenchmark';
import { getPackageVersion } from '../version';

/**
 * Generates audit and economic validation markdown reports from local corpus
 * benchmark execution summaries. Reports distinguish measured local results
 * from heuristic estimates and do not claim external ground truth.
 */
export class ValidationReporter {
  private workspaceRoot: string;

  constructor(workspaceRoot: string) {
    this.workspaceRoot = workspaceRoot;
  }

  public generateAuditReport(summary: AggregateValidationRunSummary): string {
    const reportPath = path.resolve(this.workspaceRoot, 'REAL_WORLD_VALIDATION_AUDIT.md');

    const version = getPackageVersion();
    const auditContent = `# SHANAXON v${version} — LOCAL CORPUS VALIDATION AUDIT REPORT

## Executive Audit Summary

| Component | Implemented Behavior | Grounding Level | Caveat |
|---|---|---|---|
| **Token Estimator** | Structure-aware, extension-based character-ratio heuristic (\`Tokenizer.countTokens\`) | Local heuristic | Not a BPE tokenizer; not calibrated against provider usage or an external tokenizer. |
| **Validation Corpus (v${summary.corpusVersion})** | Local workspace snapshots + self-contained synthetic fixtures | Local/generated | No upstream repositories are cloned or pinned; \`commitSha\` values are descriptive local labels. |
| **Quality Evaluator** | Deterministic AST/signature/comment/overlap gate by default; optional local rule-based length-retention proxy | Deterministic + local proxy | No external LLM judge is called; proxy is not an answer-correctness evaluator. |
| **Evaluation Cost Isolation** | Local evaluation records \`evaluationCostUsd = 0\`; no external API call | Measured metadata | Not a substitute for a live LLM-judge study. |
| **Optimizer Overhead Calibrator** | Wraps the actual \`engine.compress\` call and records wall-clock/CPU/memory plus configured rate cost | Measured runtime + estimated cost | Overhead cost is an estimate at a configured rate (default \$0.001/sec), not provider billing. |
| **Telemetry Provider Bridge** | Captures provider usage when real API usage data is supplied | Local telemetry | Accuracy depends on whether real provider usage headers are available. |
| **Persistent Economics Ledger** | \`.shanaxon/economics_ledger.json\` cross-session receipt storage | Local persistence | Counts are estimates from the heuristic token model and pricing table. |

---

## 1. Scope & Honesty Notes

- The validation corpus is **local/generated**: ${summary.localWorkspaceTaskCount} local workspace snapshot tasks and ${summary.syntheticFixtureTaskCount} synthetic fixture tasks (${summary.totalCorpusTasks} total).
- ${summary.corpusProvenanceNote}
- Token counts are produced by Shanaxon's local heuristic estimator. Savings percentages are relative to that estimator and should not be read as exact billing reductions.
- Quality is checked by deterministic structural gates and, when enabled, a local rule-based heuristic proxy. No external LLM judge was used and no external evaluation cost was incurred.

---

## 2. Quantitative Validation Results (This Run)

- **Validation Corpus Tasks Processed**: ${summary.totalCorpusTasks}
- **Local Workspace Snapshot Tasks**: ${summary.localWorkspaceTaskCount}
- **Synthetic Fixture Tasks**: ${summary.syntheticFixtureTaskCount}
- **Tasks With Reduced Estimated Input Tokens**: ${summary.q1_tokensReducedCount} (average reduction among reduced tasks: ${summary.q1_avgTokenReductionPct}%)
- **Tasks Passing Quality Floor**: ${summary.q2_qualityMaintainedCount} (${summary.q2_qualityMaintainedRatePct}%)
- **False Optimizations (optimized despite quality failure)**: ${summary.q2_falseOptimizationCount}
- **Estimated Net Financial Savings**: $${summary.q3_netSavingsUsd} (${summary.q3_netSavingsPct}% of baseline estimate)
- **Isolated Evaluation API Cost**: $${summary.totalEvaluationCostUsd}

The separate deterministic component benchmark suite (\`run_benchmark\`) exercises tool and component behavior; it is not a statistical study of downstream LLM answer quality.

---

## 3. Risk & Interpretation Notes

> [!NOTE]
> In this run, **${summary.q2_falseOptimizationCount}** tasks were optimized despite failing the configured deterministic quality floor. This is a local property of the quality gate over the listed corpus, not a guarantee for all possible code or tasks.

*Report compiled by SHANAXON v${version} ValidationReporter on ${summary.runDate}.*
`;

    fs.writeFileSync(reportPath, auditContent, 'utf-8');
    return reportPath;
  }

  public generateEconomicValidationReport(summary: AggregateValidationRunSummary): string {
    const reportPath = path.resolve(this.workspaceRoot, 'REAL_WORLD_ECONOMIC_VALIDATION.md');

    const economicContent = `# SHANAXON v${getPackageVersion()} — LOCAL CORPUS ECONOMIC & QUALITY VALIDATION REPORT

## Executive Summary Table

| Core Validation Dimension | Measured Result (This Run) | Interpretation |
|---|---|---|
| **Total Validation Corpus Tasks** | ${summary.totalCorpusTasks} (${summary.localWorkspaceTaskCount} local snapshots, ${summary.syntheticFixtureTaskCount} synthetic fixtures) | Local/generated corpus, not upstream pinned repositories |
| **Question 1: Token Reduction** | ${summary.q1_tokensReducedCount} tasks reduced estimated tokens (${summary.q1_avgTokenReductionPct}% average among reduced tasks) | Based on local heuristic token estimator |
| **Question 2: Quality Retention** | ${summary.q2_qualityMaintainedRatePct}% passed deterministic quality checks | Structural/overlap signals only; no LLM judge |
| **Question 3: Estimated Total Cost** | **$${summary.q3_netSavingsUsd} estimated net savings** (${summary.q3_netSavingsPct}% vs baseline estimate) | Configurable pricing/overhead estimates, not provider invoices |
| **Baseline Estimated Model Cost** | $${summary.q3_totalBaselineSpendUsd} | Pricing table + heuristic token counts |
| **Shanaxon Estimated Total Spend** | $${summary.q3_totalOptimizedSpendUsd} (Model: $${(summary.q3_totalOptimizedSpendUsd - summary.q3_totalOptimizerOverheadUsd).toFixed(6)}, Overhead: $${summary.q3_totalOptimizerOverheadUsd}) | Includes estimated optimizer overhead |
| **Abstentions** | ${summary.q3_correctAbstentionCount} tasks fell back or skipped | Gate emitted \`DO NOT OPTIMIZE\` / preflight skip |
| **False Optimization Count** | ${summary.q2_falseOptimizationCount} tasks | Optimized candidate failed quality floor |
| **Isolated Evaluation API Cost** | $${summary.totalEvaluationCostUsd} (\`evaluationCostUsd\`) | No external API judge is invoked |

---

## Evaluation of the 3 Validation Questions (Local Evidence)

### Question 1: Did Shanaxon reduce estimated tokens?
- For this run, **${summary.q1_tokensReducedCount} of ${summary.totalCorpusTasks}** tasks had lower estimated input tokens after optimization.
- Average reduction among those tasks was **${summary.q1_avgTokenReductionPct}%** using Shanaxon's local heuristic token estimator.
- Tasks that skipped preflight or correctly fell back to baseline remain at baseline token counts.

### Question 2: Did Shanaxon maintain structural quality?
- **${summary.q2_qualityMaintainedCount} of ${summary.totalCorpusTasks}** tasks (${summary.q2_qualityMaintainedRatePct}%) passed the configured deterministic quality checks.
- **${summary.q2_falseOptimizationCount}** optimized tasks failed the quality floor.
- These checks measure structural/signature/comment/overlap retention, not downstream answer correctness.

### Question 3: Did Shanaxon reduce estimated total cost?
- Baseline estimated spend across the corpus: **$${summary.q3_totalBaselineSpendUsd}**
- Shanaxon estimated spend (model estimate + optimizer overhead estimate): **$${summary.q3_totalOptimizedSpendUsd}**
- **Estimated net savings: $${summary.q3_netSavingsUsd}** (${summary.q3_netSavingsPct}% of baseline estimate)
- Where token reduction would produce non-positive estimated savings or quality loss, the gate fell back to baseline (${summary.q3_correctAbstentionCount} abstentions/skips).

---

## Provenance & Reproducibility

${summary.corpusProvenanceNote}

| Provenance Type | Task Count | Source |
|---|---|---|
| Local workspace snapshot | ${summary.localWorkspaceTaskCount} | TypeScript files scanned from this workspace \`src/\` at corpus build time |
| Synthetic fixture | ${summary.syntheticFixtureTaskCount} | Self-contained snippets generated locally by \`CorpusBuilder\` |

- Corpus version: \`${summary.corpusVersion}\`
- Report run date: \`${summary.runDate}\`

---

## Limitations & Conclusion

- This report is a **local validation harness result**, not a live-provider or third-party benchmark. It does not establish exact provider token counts, real invoice savings, or general answer-quality improvements.
- No external LLM judge is used; \`evaluationCostUsd\` is $0 because evaluation is deterministic/local.
- Token counts come from a local heuristic estimator and costs come from a local pricing table plus an estimated optimizer overhead rate.
- Within those limits, the run shows whether the optimizer's gating logic reduced estimated context cost while preserving the deterministic structural quality checks on this corpus.
`;

    fs.writeFileSync(reportPath, economicContent, 'utf-8');
    return reportPath;
  }
}
