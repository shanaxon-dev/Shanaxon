import * as path from 'path';

/**
 * Language-Aware Code Token Estimator.
 * A lightweight local heuristic that estimates token counts from characters using
 * extension-specific and code/comment/whitespace ratios. It is not a real BPE
 * tokenizer (cl100k/o200k, etc.) and is not calibrated against provider usage.
 */
export class Tokenizer {
  /**
   * Estimates tokens for code text using character-ratio heuristics that account
   * for file extension and code/comment/whitespace mix. Approximate, not exact.
   */
  public static countTokens(text: string, filePath?: string): number {
    if (!text || text.trim().length === 0) {
      return 0;
    }

    const totalChars = text.length;
    const ext = filePath ? path.extname(filePath).toLowerCase() : '';

    // Calculate structural metrics
    const lines = text.split('\n');
    let commentChars = 0;
    let codeChars = 0;
    let whitespaceChars = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        whitespaceChars += line.length;
      } else if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
        commentChars += line.length;
      } else {
        codeChars += line.length;
      }
    }

    // Assign character-per-token ratios based on syntax density
    let codeRatio = 3.0; // Default source code ratio
    if (ext === '.json' || ext === '.yaml' || ext === '.yml') {
      codeRatio = 2.4; // Data formats have higher token density
    } else if (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.jsx') {
      codeRatio = 2.8; // JS/TS contains many punctuation symbols
    } else if (ext === '.py' || ext === '.go' || ext === '.rs' || ext === '.java') {
      codeRatio = 3.1;
    }

    const commentRatio = 4.0; // Natural language comments have lower token density
    const whitespaceRatio = 5.0; // Approximate character ratio for indentation/whitespace

    const estimatedCodeTokens = codeChars / codeRatio;
    const estimatedCommentTokens = commentChars / commentRatio;
    const estimatedWhitespaceTokens = whitespaceChars / whitespaceRatio;

    const totalEstimated = Math.ceil(estimatedCodeTokens + estimatedCommentTokens + estimatedWhitespaceTokens);
    return Math.max(1, totalEstimated);
  }
}
