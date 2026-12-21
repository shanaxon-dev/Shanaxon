import * as fs from 'fs';
import * as path from 'path';
import { RealExperimentAggregateSummary } from './realProviderExperiment';
import { getPackageVersion } from '../version';

export class ProviderValidationReporter {
  private workspaceRoot: string;

  constructor(workspaceRoot: string) {
    this.workspaceRoot = workspaceRoot;
  }

  public generateReport(summary: RealExperimentAggregateSummary): string {
    const reportPath = path.resolve(this.workspaceRoot, 'PROVIDER_VALIDATION_REPORT.md');

    const mockNotice = summary.isMockMode
      ? `> [!IMPORTANT]\n> **MOCK MODE NOTICE**: This run used simulated LLM provider responses because no API key was supplied. Response content and billing totals are synthetic; token counts are produced by Shanaxon's local heuristic token estimator, not provider usage headers or a BPE tokenizer. Pricing uses the local model pricing table and should be treated as an illustration only.`
      : `> [!NOTE]\n> **REAL PROVIDER MODE**: This experiment ran using live LLM provider API responses (${summary.provider} / ${summary.model}). Token counts and costs are taken from provider response usage data where available; local heuristic estimates are used by the optimizer pipeline.`;

    const reasonsList = Object.entries(summary.diagnostic.decisionReasonsBreakdown)
      .map(([r, count]) => `- \`${r}\`: **${count} tasks**`)
      .join('\n');

    const recsList = summary.diagnostic.recommendations.map(r => `- ${r}`).join('\n');

    const version = getPackageVersion();
    const mdContent = `# SHANAXON v${version} — PROVIDER VALIDATION REPORT

${mockNotice}

## Experiment Comparison Summary

| Metric Dimension | Baseline LLM Call | Shanaxon Optimized Call | Variance / Savings |
|---|---|---|---|
| **Total Test Tasks** | ${summary.totalTasks} tasks | ${summary.totalTasks} tasks | — |
| **Provider / Model** | \`${summary.provider}\` / \`${summary.model}\` | \`${summary.provider}\` / \`${summary.model}\` | — |
| **Input Tokens** | ${summary.totalBaselineInputTokens.toLocaleString()} tokens | ${summary.totalOptimizedInputTokens.toLocaleString()} tokens | **-${summary.totalInputTokensReduced.toLocaleString()} tokens** (${summary.avgInputTokenReductionPct}%) |
| **Model API Bill** | $${summary.totalBaselineCostUsd.toFixed(6)} | $${summary.totalOptimizedModelCostUsd.toFixed(6)} | -$${(summary.totalBaselineCostUsd - summary.totalOptimizedModelCostUsd).toFixed(6)} |
| **Optimizer Overhead** | $0.000000 | $${summary.totalOptimizerOverheadUsd.toFixed(6)} | +$${summary.totalOptimizerOverheadUsd.toFixed(6)} |
| **Estimated Total User Spend** | $${summary.totalBaselineCostUsd.toFixed(6)} | **$${summary.totalOptimizedTotalSpendUsd.toFixed(6)}** | **Net Savings: $${summary.netFinancialSavingsUsd.toFixed(6)}** (${summary.netFinancialSavingsPct}%) |
| **Keyword-Match Quality Proxy** | Baseline reference | **${summary.qualityMaintainedRatePct}%** maintained proxy threshold | Local keyword check, not a human or LLM answer-quality score |
| **Task Success Rate** | Baseline ground truth | **${summary.overallTaskSuccessRatePct}%** | Net estimated savings > 0 and keyword proxy maintained |

---

## Decision Diagnostic & Optimization Rate Audit

- **Total Tasks Analyzed**: ${summary.diagnostic.totalTasksAnalyzed}
- **Optimized (OPTIMIZE)**: **${summary.optimizedCount} tasks** (${summary.optimizationRatePct}%)
- **Fell Back to Baseline (FALLBACK_BASELINE)**: **${summary.fallbackCount} tasks**
- **Skipped at Preflight (SKIP_TOO_SMALL)**: **${summary.skipCount} tasks**

### Decision Reason Breakdown
${reasonsList}

### Context Size Distribution
- **Under 150 Tokens**: ${summary.diagnostic.contextSizeDistribution.under150Tokens} tasks (Preflight floor skipped)
- **150 to 500 Tokens**: ${summary.diagnostic.contextSizeDistribution.tokens150To500} tasks
- **500 to 2,000 Tokens**: ${summary.diagnostic.contextSizeDistribution.tokens500To2000} tasks
- **Over 2,000 Tokens**: ${summary.diagnostic.contextSizeDistribution.over2000Tokens} tasks

### Fallback Reasons Breakdown
- **Quality Risk Floor Failed**: ${summary.diagnostic.fallbackCategoryBreakdown.qualityRiskFailed} tasks
- **No Meaningful Net Savings**: ${summary.diagnostic.fallbackCategoryBreakdown.noMeaningfulSavings} tasks
- **Optimizer Overhead Exceeded Savings**: ${summary.diagnostic.fallbackCategoryBreakdown.overheadTooHigh} tasks
- **Baseline Already Optimal**: ${summary.diagnostic.fallbackCategoryBreakdown.baselineAlreadyOptimal} tasks

---

## Systematic Diagnostic Recommendations

${recsList}

---

## Detailed Task Results (First 15 Tasks)

| Task ID | Workload | Baseline Tokens | Shanaxon Tokens | Decision | Reason | Net Savings ($) |
|---|---|---|---|---|---|---|
${summary.taskResults
  .slice(0, 15)
  .map(
    t =>
      `| \`${t.taskId}\` | ${t.workloadCategory} | ${t.baseline.inputTokens} | ${t.optimized.inputTokens} | \`${t.optimizer.decision}\` | \`${t.optimizer.decisionReason}\` | $${t.economics.netSavingsUsd.toFixed(6)} |`
  )
  .join('\n')}

---

## Limitations

- This run is a validation harness over local workspace tasks, not a controlled study of downstream agent answer quality.
- Token savings and costs depend on Shanaxon's local heuristic estimator and the configured/estimated optimizer overhead rate.
- In mock mode no real provider is contacted and the simulated responses cannot establish real-world billing or answer quality.

*Report generated automatically by Shanaxon ProviderValidationReporter v${version} on ${summary.runTimestamp}.*
`;

    fs.writeFileSync(reportPath, mdContent, 'utf-8');
    return reportPath;
  }
}
