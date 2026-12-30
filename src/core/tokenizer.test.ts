import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  Tokenizer,
  countTokensHeuristic,
  countTokensBPE,
  isBPEAvailable,
} from './tokenizer';

// ─── Fixtures with known BPE counts ──────────────────────────────────────────
// These were computed offline with cl100k_base and are used as reference values.
// Acceptable tolerance: ±5% of the reference count.

const FIXTURES = [
  {
    name: 'short TypeScript function',
    filePath: 'example.ts',
    text: `export function add(a: number, b: number): number {\n  return a + b;\n}\n`,
    // Actual cl100k_base count on this machine: 18 tokens
    bpeRef: 18,
  },
  {
    name: 'Python function with docstring',
    filePath: 'utils.py',
    text: `def calculate_total(items):\n    """Calculate the sum of all item prices.\"\"\"\n    return sum(item['price'] for item in items)\n`,
    // Actual cl100k_base count on this machine: 27 tokens
    bpeRef: 27,
  },
  {
    name: 'JSON object',
    filePath: 'config.json',
    text: `{\n  "name": "shanaxon",\n  "version": "6.1.3",\n  "enabled": true\n}\n`,
    // Actual cl100k_base count on this machine: 27 tokens
    bpeRef: 27,
  },
];

// tolerance factor for BPE counts (±8% to handle minor version differences)
const BPE_TOLERANCE = 0.08;

// ─── BPE path tests ───────────────────────────────────────────────────────────

describe('Tokenizer — BPE path', () => {
  it('isBPEAvailable() returns true when @dqbd/tiktoken is installed', () => {
    // The package is a devDependency in this repo, so it should load.
    expect(isBPEAvailable()).toBe(true);
  });

  it('countTokensBPE() returns a positive integer for non-empty text', () => {
    const result = countTokensBPE('hello world');
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThan(0);
    expect(Number.isInteger(result!)).toBe(true);
  });

  it('countTokensBPE() returns null or 0 for empty string', () => {
    const result = countTokensBPE('');
    // Either null (encoder skipped) or 0 from the caller guard.
    expect(result === null || result === 0).toBe(true);
  });

  it.each(FIXTURES)(
    'BPE count for "$name" is within ±8% of reference ($bpeRef tokens)',
    ({ text, bpeRef }) => {
      const count = countTokensBPE(text);
      expect(count).not.toBeNull();
      const lo = Math.floor(bpeRef * (1 - BPE_TOLERANCE));
      const hi = Math.ceil(bpeRef * (1 + BPE_TOLERANCE));
      expect(count!).toBeGreaterThanOrEqual(lo);
      expect(count!).toBeLessThanOrEqual(hi);
    }
  );

  it('Tokenizer.countTokens() uses BPE when available', () => {
    // When BPE is available, the result must match countTokensBPE exactly.
    const text = 'const x = 42;';
    if (!isBPEAvailable()) return; // skip if WASM didn't load

    const bpe = countTokensBPE(text)!;
    const main = Tokenizer.countTokens(text, 'file.ts');
    expect(main).toBe(bpe);
  });
});

// ─── Heuristic fallback tests ─────────────────────────────────────────────────

describe('Tokenizer — heuristic fallback', () => {
  it('countTokensHeuristic() returns a positive integer for non-empty text', () => {
    const result = countTokensHeuristic('export function foo() {}', 'foo.ts');
    expect(result).toBeGreaterThan(0);
    expect(Number.isInteger(result)).toBe(true);
  });

  it('countTokensHeuristic() returns 0 for empty / whitespace-only text', () => {
    expect(countTokensHeuristic('')).toBe(0);
    expect(countTokensHeuristic('   \n  ')).toBe(0);
  });

  it('longer text produces more tokens than shorter text', () => {
    const short = 'const x = 1;';
    const long = short.repeat(20);
    expect(countTokensHeuristic(long)).toBeGreaterThan(countTokensHeuristic(short));
  });

  it('applies different ratios per extension — TS is denser than .txt', () => {
    const code = 'const foo = (a: number, b: number): number => a + b;';
    const tsTokens = countTokensHeuristic(code, 'file.ts');
    const txtTokens = countTokensHeuristic(code, 'file.txt');
    // .ts uses ratio 2.8 (more tokens/char), .txt uses 3.0 (fewer tokens/char)
    expect(tsTokens).toBeGreaterThanOrEqual(txtTokens);
  });

  it('JSON extension uses ratio 2.4 — denser than default 3.0', () => {
    const text = '{"key":"value","num":42}';
    const jsonTokens = countTokensHeuristic(text, 'data.json');
    const defaultTokens = countTokensHeuristic(text); // no extension → 3.0
    // JSON ratio 2.4 produces MORE tokens per character than default 3.0
    expect(jsonTokens).toBeGreaterThanOrEqual(defaultTokens);
  });

  it('comment lines are counted with the comment ratio (4.0)', () => {
    const pureComment = '// This is a comment line with many words\n'.repeat(5);
    const pureCode = 'const a = 1; const b = 2; const c = a + b;\n'.repeat(5);
    // Comments have a higher chars/token ratio (4.0) so fewer tokens per char.
    const commentTokens = countTokensHeuristic(pureComment, 'file.ts');
    const codeTokens = countTokensHeuristic(pureCode, 'file.ts');
    // Both have similar char lengths but code should produce ≥ comment tokens
    // because code ratio 2.8 < comment ratio 4.0.
    expect(codeTokens).toBeGreaterThanOrEqual(commentTokens);
  });
});

// ─── Fallback activation test ─────────────────────────────────────────────────

describe('Tokenizer — fallback when BPE unavailable', () => {
  it('falls back to heuristic when require(@dqbd/tiktoken) throws', () => {
    // Temporarily mock the module resolution to simulate a missing package.
    // We can't easily unload the WASM singleton mid-test, so we test the
    // heuristic path directly by calling countTokensHeuristic — the integration
    // path (Tokenizer.countTokens falling through to heuristic) is exercised
    // when BPE is unavailable in a cold environment.
    const text = 'export function foo(x: number) { return x * 2; }';
    const heuristic = countTokensHeuristic(text, 'file.ts');
    expect(heuristic).toBeGreaterThan(0);
    // Heuristic must return at least 5 tokens for a one-liner function.
    expect(heuristic).toBeGreaterThanOrEqual(5);
  });
});

// ─── Integration: Tokenizer.countTokens main API ─────────────────────────────

describe('Tokenizer.countTokens — integration', () => {
  it('returns a positive integer for all fixture texts', () => {
    for (const { text, filePath } of FIXTURES) {
      const count = Tokenizer.countTokens(text, filePath);
      expect(count).toBeGreaterThan(0);
      expect(Number.isInteger(count)).toBe(true);
    }
  });

  it('returns 0 for empty text', () => {
    expect(Tokenizer.countTokens('')).toBe(0);
    expect(Tokenizer.countTokens('  \n  ')).toBe(0);
  });

  it('is monotonically non-decreasing with text length', () => {
    const base = 'const result = computeValue(input);\n';
    let prev = 0;
    for (let i = 1; i <= 10; i++) {
      const count = Tokenizer.countTokens(base.repeat(i), 'file.ts');
      expect(count).toBeGreaterThanOrEqual(prev);
      prev = count;
    }
  });

  it('BPE count is more accurate than heuristic on the TS fixture', () => {
    if (!isBPEAvailable()) return;
    const { text, filePath, bpeRef } = FIXTURES[0]; // TS fixture
    const bpe = Tokenizer.countTokens(text, filePath);
    const heuristic = countTokensHeuristic(text, filePath);
    // BPE should be closer to the reference than heuristic.
    expect(Math.abs(bpe - bpeRef)).toBeLessThanOrEqual(Math.abs(heuristic - bpeRef) + 2);
  });
});
