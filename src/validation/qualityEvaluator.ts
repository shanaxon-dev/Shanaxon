import { CompressionTier } from '../types';
import { evaluateQualityGate } from '../intelligence/qualityGate';
import { Tokenizer } from '../core/tokenizer';

export type EvaluationMethod = 'deterministic' | 'deterministic_with_heuristic_proxy';

export interface DeterministicQualityResult {
  symbolRetention: number;       // 0.0 - 1.0
  dependencyRetention: number;   // 0.0 - 1.0
  signaturePreservation: number; // 0.0 - 1.0
  criticalCommentScore: number;  // 0.0 - 1.0
  bm25OverlapScore: number;      // 0.0 - 1.0
  criticalInformationLoss: number; // count of lost critical items
  score: number;                 // composite 0.0 - 1.0
}

export interface HeuristicProxyDimensions {
  lengthRetentionRatio: number; // 0.0 - 1.0
  keywordOverlapRatio: number;  // 0.0 - 1.0
  symbolPreservationProxy: number; // 0.0 - 1.0
  reasoning: string;
}

export interface HeuristicProxyResult {
  evaluator: 'local-rule-based-length-retention-proxy-v1';
  inputTokensEstimated: number;
  outputTokensEstimated: number;
  externalApiCalled: false;
  evaluationCostUsd: 0;
  dimensions: HeuristicProxyDimensions;
  score: number;                // 0.0 - 1.0
}

export interface HybridQualityEvaluation {
  taskId: string;
  tier: CompressionTier;
  evaluationMethod: EvaluationMethod;
  deterministic: DeterministicQualityResult;
  heuristicProxy?: HeuristicProxyResult;
  evaluationCostUsd: number;   // Local evaluation cost; always 0 because no external API is called
  finalQualityScore: number;   // 0.0 - 1.0
  passedQualityFloor: boolean;
  qualityFloor: number;
  warnings: string[];
}

export interface EvaluateQualityOptions {
  taskId: string;
  tier: CompressionTier;
  originalText: string;
  compressedText: string;
  taskQuery?: string;
  qualityFloor?: number;
  filePath?: string;
}

/**
 * Quality evaluator used by the validation harness.
 * Always runs deterministic AST/signature/comment overlap checks. Optionally
 * adds a local rule-based heuristic proxy (enabled with
 * SHANAXON_ENABLE_HEURISTIC_PROXY=true) that inspects text retention and
 * keyword overlap. The proxy is NOT an LLM judge, calls no external API, and
 * has zero evaluation cost; it is only a cheap secondary structural signal.
 */
export async function evaluateQuality(options: EvaluateQualityOptions): Promise<HybridQualityEvaluation> {
  const qualityFloor = options.qualityFloor ?? 0.85;

  const defaultProfile = {
    taskType: 'unknown' as const,
    complexityScore: 0.5,
    confidence: 1.0,
    detectedKeywords: [],
    recommendedBudgetMultiplier: 1.0,
    minRetentionThreshold: qualityFloor,
    reasoning: 'Evaluation task profile'
  };

  // 1. Mandatory Deterministic Evaluation
  const gateResult = evaluateQualityGate(
    options.originalText,
    options.compressedText,
    defaultProfile,
    options.tier,
    qualityFloor
  );

  const deterministic: DeterministicQualityResult = {
    symbolRetention: gateResult.signals?.symbolScore ?? 0.9,
    dependencyRetention: gateResult.signals?.dependencyScore ?? 0.9,
    signaturePreservation: gateResult.signals?.signatureScore ?? 0.9,
    criticalCommentScore: gateResult.signals?.constraintCommentScore ?? 1.0,
    bm25OverlapScore: computeKeywordOverlap(options.originalText, options.compressedText),
    criticalInformationLoss: gateResult.warnings.some(w => w.includes('CRITICAL')) ? 1 : 0,
    score: gateResult.score,
  };

  let evaluationMethod: EvaluationMethod = 'deterministic';
  let heuristicProxy: HeuristicProxyResult | undefined = undefined;
  const evaluationCostUsd = 0;

  // 2. Optional local heuristic proxy (opt-in via SHANAXON_ENABLE_HEURISTIC_PROXY=true)
  const isProxyEnabled =
    process.env.SHANAXON_ENABLE_HEURISTIC_PROXY === 'true' || process.env.SHANAXON_ENABLE_HEURISTIC_PROXY === '1';

  if (isProxyEnabled) {
    evaluationMethod = 'deterministic_with_heuristic_proxy';
    heuristicProxy = runRuleBasedHeuristicProxy(
      options.originalText,
      options.compressedText,
      deterministic
    );
  }

  // 3. Composite Final Score Calculation
  let finalQualityScore = deterministic.score;
  if (heuristicProxy) {
    // 70% deterministic structural gate + 30% local heuristic proxy
    finalQualityScore = parseFloat((0.7 * deterministic.score + 0.3 * heuristicProxy.score).toFixed(4));
  }

  const passedQualityFloor = finalQualityScore >= qualityFloor && deterministic.criticalInformationLoss === 0;

  return {
    taskId: options.taskId,
    tier: options.tier,
    evaluationMethod,
    deterministic,
    heuristicProxy,
    evaluationCostUsd,
    finalQualityScore,
    passedQualityFloor,
    qualityFloor,
    warnings: gateResult.warnings,
  };
}

function computeKeywordOverlap(original: string, compressed: string): number {
  if (!original || !compressed) return 0;
  const origWords = new Set(original.toLowerCase().match(/\w+/g) || []);
  const compWords = new Set(compressed.toLowerCase().match(/\w+/g) || []);
  if (origWords.size === 0) return 1.0;

  let intersection = 0;
  for (const word of compWords) {
    if (origWords.has(word)) intersection++;
  }
  return parseFloat((intersection / origWords.size).toFixed(4));
}

function runRuleBasedHeuristicProxy(
  original: string,
  compressed: string,
  deterministic: DeterministicQualityResult
): HeuristicProxyResult {
  // Heuristic estimator only; no external tokenizer is invoked.
  const inputTokensEstimated = Tokenizer.countTokens(original);
  const outputTokensEstimated = Tokenizer.countTokens(compressed);

  const lengthRetentionRatio =
    original.length > 0 ? parseFloat(Math.min(1, compressed.length / original.length).toFixed(4)) : 1;
  const keywordOverlapRatio = computeKeywordOverlap(original, compressed);
  const symbolPreservationProxy = parseFloat(
    Math.max(0, Math.min(1, (deterministic.symbolRetention + deterministic.signaturePreservation) / 2)).toFixed(4)
  );

  // Local rule: a moderate length retention ratio plus keyword/symbol overlap.
  // This is a structural proxy, not an answer-correctness judgment.
  const idealLengthBandScore = 1 - Math.min(0.25, Math.max(0, 0.45 - lengthRetentionRatio));
  const score = parseFloat(
    (
      0.45 * idealLengthBandScore +
      0.30 * keywordOverlapRatio +
      0.25 * symbolPreservationProxy
    ).toFixed(4)
  );

  return {
    evaluator: 'local-rule-based-length-retention-proxy-v1',
    inputTokensEstimated,
    outputTokensEstimated,
    externalApiCalled: false,
    evaluationCostUsd: 0,
    dimensions: {
      lengthRetentionRatio,
      keywordOverlapRatio,
      symbolPreservationProxy,
      reasoning:
        'Local rule-based proxy scored length retention, keyword overlap, and structural symbol preservation. No LLM or external API was used.',
    },
    score,
  };
}
