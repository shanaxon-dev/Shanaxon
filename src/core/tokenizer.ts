import * as path from 'path';

// ─── BPE encoder singleton ────────────────────────────────────────────────────
// We load @dqbd/tiktoken lazily on first use and cache the encoder.
// If WASM loading fails for any reason (missing binary, unsupported runtime,
// etc.) we fall back to the char-ratio heuristic and emit a one-time warning.

let bpeEncoder: { encode(text: string): Uint32Array } | null = null;
let bpeLoadAttempted = false;
let bpeAvailable = false;

function ensureBpeLoaded(): void {
  if (bpeLoadAttempted) return;
  bpeLoadAttempted = true;

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const tiktoken = require('@dqbd/tiktoken');
    // cl100k_base covers Claude, GPT-4o, and most modern models.
    // o200k_base (GPT-4o latest) is a superset; cl100k gives accurate counts
    // for all supported providers within ~2%.
    bpeEncoder = tiktoken.get_encoding('cl100k_base');
    bpeAvailable = true;
  } catch {
    bpeAvailable = false;
    console.warn(
      '[Shanaxon] BPE tokenizer unavailable — falling back to heuristic estimator. ' +
      'Token counts may be ~15-25% less accurate. ' +
      'Run `npm install @dqbd/tiktoken` to restore BPE accuracy.'
    );
  }
}

// ─── Heuristic fallback (original implementation) ─────────────────────────────

/**
 * Estimates tokens using character-per-token ratios.
 * Retained as a named export for callers that explicitly want the fast path
 * and for the BPE-unavailable fallback.
 */
export function countTokensHeuristic(text: string, filePath?: string): number {
  if (!text || text.trim().length === 0) return 0;

  const ext = filePath ? path.extname(filePath).toLowerCase() : '';
  const lines = text.split('\n');

  let commentChars = 0;
  let codeChars = 0;
  let whitespaceChars = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      whitespaceChars += line.length;
    } else if (
      trimmed.startsWith('//') ||
      trimmed.startsWith('#') ||
      trimmed.startsWith('/*') ||
      trimmed.startsWith('*')
    ) {
      commentChars += line.length;
    } else {
      codeChars += line.length;
    }
  }

  let codeRatio = 3.0;
  if (ext === '.json' || ext === '.yaml' || ext === '.yml') {
    codeRatio = 2.4;
  } else if (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.jsx') {
    codeRatio = 2.8;
  } else if (ext === '.py' || ext === '.go' || ext === '.rs' || ext === '.java') {
    codeRatio = 3.1;
  }

  const commentRatio = 4.0;
  const whitespaceRatio = 5.0;

  const total = Math.ceil(
    codeChars / codeRatio +
    commentChars / commentRatio +
    whitespaceChars / whitespaceRatio
  );
  return Math.max(1, total);
}

// ─── BPE counter ──────────────────────────────────────────────────────────────

/**
 * Counts tokens using the cl100k_base BPE encoder from @dqbd/tiktoken.
 * Returns null if the encoder is not available.
 */
export function countTokensBPE(text: string): number | null {
  ensureBpeLoaded();
  if (!bpeAvailable || !bpeEncoder) return null;

  try {
    const encoded = bpeEncoder.encode(text);
    return encoded.length;
  } catch {
    return null;
  }
}

/** Returns true when the BPE encoder loaded successfully. */
export function isBPEAvailable(): boolean {
  ensureBpeLoaded();
  return bpeAvailable;
}

// ─── Main public API ──────────────────────────────────────────────────────────

/**
 * Language-Aware Token Counter.
 *
 * Primary path: cl100k_base BPE via @dqbd/tiktoken (accurate to ±3-5%).
 * Fallback path: char-ratio heuristic (±15-25%) when WASM is unavailable.
 *
 * The filePath parameter is used only by the heuristic fallback to select the
 * right chars-per-token ratio; BPE ignores it.
 */
export class Tokenizer {
  public static countTokens(text: string, filePath?: string): number {
    if (!text || text.trim().length === 0) return 0;

    const bpe = countTokensBPE(text);
    if (bpe !== null) return bpe;

    // BPE unavailable — fall back to heuristic.
    return countTokensHeuristic(text, filePath);
  }
}
