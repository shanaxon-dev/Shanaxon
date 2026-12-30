import * as fs from 'fs';
import * as path from 'path';
import { CorpusBuilder, CorpusDefinition } from './corpusBuilder';
import { OptimizerCalibrator } from './optimizerCalibrator';
import { EconomicValidator, SingleTaskValidationResult } from './economicValidator';
import { ProviderUsageCapturer } from '../telemetry/providerUsageCapturer';
import { ValidationReporter } from '../reporting/validationReporter';
import { getPackageVersion } from '../version';

export interface AggregateValidationRunSummary {
  runDate: string;
  totalCorpusTasks: number;
  corpusVersion: string;
  corpusProvenanceNote: string;

  // Question 1 Summary: Token Reduction (heuristic token estimator)
  q1_tokensReducedCount: number;
  q1_avgTokenReductionPct: number;

  // Question 2 Summary: Quality Retention (deterministic gate + optional local proxy)
  q2_qualityMaintainedCount: number;
  q2_qualityMaintainedRatePct: number;
  q2_falseOptimizationCount: number; // Optimized when quality failed (Target: 0)

  // Question 3 Summary: Total Estimated Economic Cost Reduction
  q3_costReducedCount: number;
  q3_correctAbstentionCount: number;  // Correctly fell back to baseline when savings <= 0
  q3_totalBaselineSpendUsd: number;
  q3_totalOptimizedSpendUsd: number;
  q3_totalOptimizerOverheadUsd: number;
  q3_netSavingsUsd: number;
  q3_netSavingsPct: number;
  q3_overallTaskSuccessRatePct: number; // Net savings > 0 AND quality maintained

  // Evaluation & Provenance Metadata
  totalEvaluationCostUsd: number;
  localWorkspaceTaskCount: number;
  syntheticFixtureTaskCount: number;
  ossFixtureTaskCount?: number;
  results: SingleTaskValidationResult[];
}

export async function runRealWorldValidationBenchmark(workspaceRoot: string): Promise<AggregateValidationRunSummary> {
  console.log('===========================================================');
  console.log(`SHANAXON v${getPackageVersion()} — LOCAL CORPUS ECONOMIC & QUALITY VALIDATION`);
  console.log('===========================================================');

  // 1. Build or Load Local Validation Corpus (workspace snapshots + synthetic fixtures)
  const corpusBuilder = new CorpusBuilder(workspaceRoot);
  let corpus: CorpusDefinition;
  try {
    const loaded = corpusBuilder.loadCorpus();
    const loadedLocal = Array.isArray(loaded.tasks)
      ? loaded.tasks.filter(t => t.provenance?.provenanceType === 'local_workspace_snapshot').length
      : 0;
    const loadedSynthetic = Array.isArray(loaded.tasks)
      ? loaded.tasks.filter(t => t.provenance?.provenanceType === 'synthetic_fixture').length
      : 0;
    const ratiosMatch =
      loaded.totalTasks > 0 &&
      Math.abs((loadedLocal / loaded.totalTasks) * 100 - loaded.localWorkspaceRatioPct) < 0.2 &&
      Math.abs((loadedSynthetic / loaded.totalTasks) * 100 - loaded.syntheticFixtureRatioPct) < 0.2;
    if (
      (loaded.version === '1.1.0' || loaded.version === '1.2.0') &&
      typeof loaded.provenanceNote === 'string' &&
      Array.isArray(loaded.tasks) &&
      loaded.totalTasks === loaded.tasks.length
    ) {
      corpus = loaded;
    } else {
      console.log('Rebuilding 200-task corpus (local workspace snapshots + synthetic fixtures)...');
      corpus = await corpusBuilder.buildAndSaveCorpus();
    }
  } catch {
    console.log('Building initial 200-task local corpus (local workspace snapshots + synthetic fixtures)...');
    corpus = await corpusBuilder.buildAndSaveCorpus();
  }

  // 2. Initialize Calibration & Validation Engines
  const calibrator = new OptimizerCalibrator(workspaceRoot);
  const validator = new EconomicValidator(workspaceRoot, calibrator);
  await validator.init();

  console.log(`Executing validation across ${corpus.totalTasks} corpus tasks...`);
  const results: SingleTaskValidationResult[] = [];

  for (const task of corpus.tasks) {
    const res = await validator.validateTask(task);
    results.push(res);
  }

  // 3. Generate Calibration Report
  calibrator.generateCalibrationReport();

  // 4. Compute Aggregate Metrics for the 3 Fundamental Questions
  let q1_reducedTokensCount = 0;
  let sumTokenReductionPct = 0;

  let q2_qualityMaintainedCount = 0;
  let q2_falseOptimizationCount = 0;

  let q3_costReducedCount = 0;
  let q3_correctAbstentionCount = 0;
  let totalBaselineSpend = 0;
  let totalOptimizedSpend = 0;
  let totalOptimizerOverhead = 0;
  let totalEvaluationCostUsd = 0;
  let overallSuccessCount = 0;

  let localWorkspaceTaskCount = 0;
  let syntheticFixtureTaskCount = 0;
  let ossFixtureTaskCount = 0;

  for (const r of results) {
    if (r.provenance.provenanceType === 'local_workspace_snapshot') {
      localWorkspaceTaskCount++;
    } else if (r.provenance.provenanceType === 'external_oss_fixture') {
      ossFixtureTaskCount++;
    } else {
      syntheticFixtureTaskCount++;
    }

    totalEvaluationCostUsd += r.evaluationCostUsd;

    if (r.question1_tokensReduced) {
      q1_reducedTokensCount++;
      sumTokenReductionPct += r.tokenReductionPct;
    }

    if (r.question2_qualityMaintained) {
      q2_qualityMaintainedCount++;
    }

    if (r.decision === 'OPTIMIZE' && !r.question2_qualityMaintained) {
      q2_falseOptimizationCount++;
    }

    totalBaselineSpend += r.baselineTotalCostUsd;
    totalOptimizedSpend += r.optimizedTotalCostUsd;
    totalOptimizerOverhead += r.optimizerOverheadCostUsd;

    if (r.question3_totalCostReduced) {
      q3_costReducedCount++;
    }

    if (r.decision === 'FALLBACK_BASELINE' || r.decision === 'SKIP_TOO_SMALL') {
      q3_correctAbstentionCount++;
    }

    if (r.decision === 'OPTIMIZE' && r.question3_totalCostReduced && r.question2_qualityMaintained) {
      overallSuccessCount++;
    }
  }

  const netSavingsUsd = parseFloat((totalBaselineSpend - totalOptimizedSpend).toFixed(6));
  const netSavingsPct = totalBaselineSpend > 0 ? parseFloat(((netSavingsUsd / totalBaselineSpend) * 100).toFixed(2)) : 0;
  const avgTokenReductionPct = q1_reducedTokensCount > 0 ? parseFloat((sumTokenReductionPct / q1_reducedTokensCount).toFixed(2)) : 0;
  const qualityMaintainedRatePct = parseFloat(((q2_qualityMaintainedCount / results.length) * 100).toFixed(1));
  const overallTaskSuccessRatePct = parseFloat(((overallSuccessCount / results.length) * 100).toFixed(1));

  const summary: AggregateValidationRunSummary = {
    runDate: new Date().toISOString(),
    totalCorpusTasks: results.length,
    corpusVersion: corpus.version,
    corpusProvenanceNote: corpus.provenanceNote,
    q1_tokensReducedCount: q1_reducedTokensCount,
    q1_avgTokenReductionPct: avgTokenReductionPct,
    q2_qualityMaintainedCount,
    q2_qualityMaintainedRatePct: qualityMaintainedRatePct,
    q2_falseOptimizationCount,
    q3_costReducedCount,
    q3_correctAbstentionCount,
    q3_totalBaselineSpendUsd: parseFloat(totalBaselineSpend.toFixed(6)),
    q3_totalOptimizedSpendUsd: parseFloat(totalOptimizedSpend.toFixed(6)),
    q3_totalOptimizerOverheadUsd: parseFloat(totalOptimizerOverhead.toFixed(6)),
    q3_netSavingsUsd: netSavingsUsd,
    q3_netSavingsPct: netSavingsPct,
    q3_overallTaskSuccessRatePct: overallTaskSuccessRatePct,
    totalEvaluationCostUsd: parseFloat(totalEvaluationCostUsd.toFixed(6)),
    localWorkspaceTaskCount,
    syntheticFixtureTaskCount,
    ossFixtureTaskCount,
    results,
  };

  // Save report JSON
  const reportDir = path.resolve(workspaceRoot, 'validation', 'reports');
  if (!fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  const dateStr = new Date().toISOString().split('T')[0];
  const reportPath = path.resolve(reportDir, `validation_run_${dateStr}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2), 'utf-8');

  // Generate Markdown Reports
  const reporter = new ValidationReporter(workspaceRoot);
  const auditPath = reporter.generateAuditReport(summary);
  const econPath = reporter.generateEconomicValidationReport(summary);

  console.log(`Validation Complete! JSON written to ${reportPath}`);
  console.log(`Audit Report: ${auditPath}`);
  console.log(`Economic Validation Report: ${econPath}`);
  return summary;
}

if (require.main === module) {
  runRealWorldValidationBenchmark(process.cwd()).then(s => {
    console.log(`\nValidation Summary (local corpus, heuristic token estimates):`);
    console.log(`- Total Tasks: ${s.totalCorpusTasks} (${s.localWorkspaceTaskCount} local workspace, ${s.syntheticFixtureTaskCount} synthetic, ${s.ossFixtureTaskCount ?? 0} OSS fixtures)`);
    console.log(`- Overall Task Success Rate: ${s.q3_overallTaskSuccessRatePct}%`);
    console.log(`- Estimated Net Financial Savings: $${s.q3_netSavingsUsd} (${s.q3_netSavingsPct}%)`);
    console.log(`- False Optimizations: ${s.q2_falseOptimizationCount}`);
  });
}
