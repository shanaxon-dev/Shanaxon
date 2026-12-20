import * as fs from 'fs';
import * as path from 'path';
import { Tokenizer } from '../core/tokenizer';

export interface TokenEstimatorComparisonResult {
  sampledFilesCount: number;
  totalCharacters: number;
  genericHeuristicTotalTokens: number;
  structureAwareHeuristicTotalTokens: number;
  meanRelativeDifferencePct: number;
  recommendedEstimator: 'structure-aware-heuristic' | 'generic-chars-per-token';
  groundTruthExternalTokenizerUsed: false;
  methodologyNote: string;
  charsPerTokenCalibrationFactor: number;
  samples: Array<{
    filePath: string;
    chars: number;
    genericHeuristicTokens: number;
    structureAwareHeuristicTokens: number;
    relativeDifferencePct: number;
  }>;
}

/**
 * Compares two local token-count heuristics across workspace source files:
 * - generic character division (`ceil(chars / 3.8)`)
 * - Shanaxon's extension/structure-aware char-ratio heuristic (`Tokenizer.countTokens`)
 *
 * IMPORTANT: Neither heuristic is an actual BPE tokenizer and no external
 * tokenizer (tiktoken, Anthropic, provider usage headers, etc.) is called here.
 * The structure-aware estimator is treated as the local reference, so the
 * differences reported below are agreement with that heuristic, not accuracy
 * against ground-truth model tokenization.
 */
export async function runTokenEstimatorComparison(workspaceRoot: string): Promise<TokenEstimatorComparisonResult> {
  const sampleDir = path.resolve(workspaceRoot, 'src');
  const files: string[] = [];

  function scan(dir: string) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scan(fullPath);
      } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.json') || entry.name.endsWith('.md'))) {
        files.push(fullPath);
      }
    }
  }

  scan(sampleDir);
  // Also include README if it exists
  const readmePath = path.resolve(workspaceRoot, 'README.md');
  if (fs.existsSync(readmePath)) {
    files.push(readmePath);
  }

  let totalChars = 0;
  let genericTotal = 0;
  let structureAwareTotal = 0;
  const samples: TokenEstimatorComparisonResult['samples'] = [];

  for (const file of files) {
    try {
      const text = fs.readFileSync(file, 'utf-8');
      if (!text || text.trim().length === 0) continue;

      const chars = text.length;
      totalChars += chars;

      const genericHeuristicTokens = Math.ceil(chars / 3.8);
      const structureAwareHeuristicTokens = Tokenizer.countTokens(text, file);

      genericTotal += genericHeuristicTokens;
      structureAwareTotal += structureAwareHeuristicTokens;

      const diff = Math.abs(genericHeuristicTokens - structureAwareHeuristicTokens);
      const relativeDifferencePct =
        structureAwareHeuristicTokens > 0 ? parseFloat(((diff / structureAwareHeuristicTokens) * 100).toFixed(2)) : 0;

      samples.push({
        filePath: path.relative(workspaceRoot, file).replace(/\\/g, '/'),
        chars,
        genericHeuristicTokens,
        structureAwareHeuristicTokens,
        relativeDifferencePct,
      });
    } catch {}
  }

  const charsPerTokenCalibrationFactor =
    structureAwareTotal > 0 ? parseFloat((totalChars / structureAwareTotal).toFixed(2)) : 3.8;
  const meanRelativeDifferencePct = samples.length > 0
    ? parseFloat((samples.reduce((acc, s) => acc + s.relativeDifferencePct, 0) / samples.length).toFixed(2))
    : 0;

  return {
    sampledFilesCount: samples.length,
    totalCharacters: totalChars,
    genericHeuristicTotalTokens: genericTotal,
    structureAwareHeuristicTotalTokens: structureAwareTotal,
    meanRelativeDifferencePct,
    recommendedEstimator: 'structure-aware-heuristic',
    groundTruthExternalTokenizerUsed: false,
    methodologyNote:
      'Local estimator comparison only: the structure-aware heuristic is used as reference; no external tokenizer or provider usage data validates absolute token counts.',
    charsPerTokenCalibrationFactor,
    samples,
  };
}
