import { describe, it, expect } from 'vitest';
import { evaluateQualityGate, QualityGateResult } from './qualityGate';
import type { TaskProfile } from '../types';

// ─── Shared helpers ───────────────────────────────────────────────────────────

function makeProfile(overrides: Partial<TaskProfile> = {}): TaskProfile {
  return {
    taskType: 'unknown',
    complexityScore: 0.5,
    confidence: 0.8,
    detectedKeywords: [],
    recommendedBudgetMultiplier: 1.0,
    minRetentionThreshold: 0.80,
    reasoning: 'test profile',
    ...overrides,
  };
}

/** Minimal TypeScript file with identifiable symbols and imports. */
const TS_ORIGINAL = `
import { readFile } from 'fs/promises';
import { join } from 'path';

export interface FileOptions {
  encoding: string;
  timeout: number;
}

export class FileReader {
  private basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  async readContent(filename: string, options: FileOptions): Promise<string> {
    const fullPath = join(this.basePath, filename);
    // IMPORTANT: always validate the encoding before reading
    return readFile(fullPath, { encoding: options.encoding as BufferEncoding });
  }
}

export function createReader(basePath: string): FileReader {
  return new FileReader(basePath);
}
`.trim();

/** Medium-tier compressed: control-flow bodies elided, signatures preserved. */
const TS_MEDIUM = `
import { readFile } from 'fs/promises';
import { join } from 'path';

export interface FileOptions {
  encoding: string;
  timeout: number;
}

export class FileReader {
  private basePath: string;

  constructor(basePath: string) { /* ... */ }

  async readContent(filename: string, options: FileOptions): Promise<string> { /* ... */ }
}

export function createReader(basePath: string): FileReader { /* ... */ }
`.trim();

/** Aggressive-tier: bodies AND signatures stripped. */
const TS_AGGRESSIVE_STRIPPED = `
import { readFile } from 'fs/promises';

export interface FileOptions { /* ... */ }
export class FileReader { /* ... */ }
export function createReader() { /* ... */ }
`.trim();

/** Completely mangled: loses most identifiers and all imports. */
const TS_MANGLED = `
export class X { m() {} }
`.trim();

// ─── Unit: basic pass / fail behaviour ────────────────────────────────────────

describe('evaluateQualityGate — basic pass/fail', () => {
  it('passes when compressed is identical to original', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_ORIGINAL, makeProfile());
    expect(result.passed).toBe(true);
    expect(result.score).toBeCloseTo(1.0, 1);
  });

  it('passes medium-tier compression that retains signatures and imports', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium');
    expect(result.passed).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0.80);
  });

  it('rejects output that drops >20% of declared symbols', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MANGLED, makeProfile(), 'aggressive', 0.80);
    expect(result.passed).toBe(false);
    expect(result.score).toBeLessThan(0.80);
  });

  it('passes for empty original content (no symbols to lose)', () => {
    const result = evaluateQualityGate('', 'any content', makeProfile());
    expect(result.passed).toBe(true);
    expect(result.score).toBe(1.0);
  });

  it('passes for non-code content (no identifiers detected)', () => {
    const prose = 'This is a plain English paragraph. No code here at all.';
    const result = evaluateQualityGate(prose, prose.slice(0, 10), makeProfile());
    expect(result.passed).toBe(true);
  });
});

// ─── Unit: comment removal should NOT penalise quality ───────────────────────

describe('evaluateQualityGate — comment removal is not penalised', () => {
  it('does not penalise removal of inline comments', () => {
    const withComments = `
export function add(a: number, b: number): number {
  // add two numbers together
  return a + b; // simple addition
}
`.trim();
    const withoutComments = `
export function add(a: number, b: number): number {
  return a + b;
}
`.trim();
    const result = evaluateQualityGate(withComments, withoutComments, makeProfile(), 'normal');
    expect(result.passed).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0.90);
  });

  it('does not penalise removal of block comments', () => {
    const withBlock = `
/* This module handles file I/O operations */
export class FileManager {
  /* Opens a file at the given path */
  open(filePath: string): void { /* ... */ }
}
`.trim();
    const withoutBlock = `
export class FileManager {
  open(filePath: string): void { /* ... */ }
}
`.trim();
    const result = evaluateQualityGate(withBlock, withoutBlock, makeProfile(), 'medium');
    expect(result.passed).toBe(true);
  });

  it('does preserve constraint comments (IMPORTANT, CRITICAL, etc.)', () => {
    const withConstraint = `
export function processPayment(amount: number): void {
  // IMPORTANT: amount must be validated before calling this function
  charge(amount);
}
`.trim();
    const withoutConstraint = `
export function processPayment(amount: number): void {
  charge(amount);
}
`.trim();
    // Removing a CRITICAL/IMPORTANT comment should lower the constraint score.
    const withResult = evaluateQualityGate(withConstraint, withConstraint, makeProfile());
    const withoutResult = evaluateQualityGate(withConstraint, withoutConstraint, makeProfile(), 'aggressive');
    // Keeping the constraint comment should produce a higher or equal score.
    expect(withResult.score).toBeGreaterThanOrEqual(withoutResult.score);
  });
});

// ─── Unit: fallback tier assignment ──────────────────────────────────────────

describe('evaluateQualityGate — fallback tier assignment', () => {
  it('sets fallbackTier to medium when aggressive fails', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MANGLED, makeProfile(), 'aggressive', 0.80);
    expect(result.passed).toBe(false);
    expect(result.fallbackTier).toBe('medium');
  });

  it('sets fallbackTier to normal when medium fails', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MANGLED, makeProfile(), 'medium', 0.80);
    expect(result.passed).toBe(false);
    expect(result.fallbackTier).toBe('normal');
  });

  it('sets no fallbackTier when normal tier fails (already at floor)', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MANGLED, makeProfile(), 'normal', 0.80);
    expect(result.passed).toBe(false);
    expect(result.fallbackTier).toBeUndefined();
  });

  it('does not set fallbackTier when gate passes', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium');
    expect(result.passed).toBe(true);
    expect(result.fallbackTier).toBeUndefined();
  });
});

// ─── Unit: threshold from taskProfile ────────────────────────────────────────

describe('evaluateQualityGate — threshold handling', () => {
  it('uses minRetentionScore param over taskProfile.minRetentionThreshold', () => {
    const profile = makeProfile({ minRetentionThreshold: 0.95 });
    // With a very lenient explicit floor the same output should pass.
    const lenient = evaluateQualityGate(TS_ORIGINAL, TS_AGGRESSIVE_STRIPPED, profile, 'aggressive', 0.30);
    expect(lenient.passed).toBe(true);
  });

  it('uses taskProfile.minRetentionThreshold when no explicit floor given', () => {
    const strictProfile = makeProfile({ minRetentionThreshold: 0.99 });
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, strictProfile, 'medium');
    // Medium compression won't meet a 0.99 threshold.
    expect(result.passed).toBe(false);
  });

  it('defaults to 0.80 when neither profile nor explicit floor is provided', () => {
    const profileNoThreshold = makeProfile({ minRetentionThreshold: undefined as any });
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, profileNoThreshold, 'medium');
    // Medium should comfortably pass the 0.80 default.
    expect(result.passed).toBe(true);
  });
});

// ─── Unit: signals object ────────────────────────────────────────────────────

describe('evaluateQualityGate — signals', () => {
  it('returns all five signal scores when content has code identifiers', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium');
    expect(result.signals).toBeDefined();
    expect(result.signals!.symbolScore).toBeGreaterThanOrEqual(0);
    expect(result.signals!.symbolScore).toBeLessThanOrEqual(1);
    expect(result.signals!.dependencyScore).toBeGreaterThanOrEqual(0);
    expect(result.signals!.signatureScore).toBeGreaterThanOrEqual(0);
    expect(result.signals!.constraintCommentScore).toBeGreaterThanOrEqual(0);
    expect(result.signals!.apiRetentionScore).toBeDefined();
  });

  it('dependency score is 1.0 when all imports are retained', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium');
    expect(result.signals!.dependencyScore).toBeCloseTo(1.0, 1);
  });

  it('dependency score drops when imports are removed', () => {
    const result = evaluateQualityGate(TS_ORIGINAL, TS_MANGLED, makeProfile(), 'aggressive');
    expect(result.signals!.dependencyScore).toBeLessThan(1.0);
  });
});

// ─── Integration: request-scoped cache ───────────────────────────────────────

describe('evaluateQualityGate — request-scoped cache', () => {
  it('returns identical result object on cache hit', () => {
    const cache = new Map<string, QualityGateResult>();
    const r1 = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80, cache);
    const r2 = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80, cache);
    // Same object reference — cache was hit.
    expect(r1).toBe(r2);
  });

  it('calls inner logic only once for two identical calls with same cache', () => {
    const cache = new Map<string, QualityGateResult>();
    // Warm the cache.
    evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80, cache);
    // Cache should have exactly one entry.
    expect(cache.size).toBe(1);
    // Second call with same args hits cache — size stays at 1.
    evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80, cache);
    expect(cache.size).toBe(1);
  });

  it('different tiers produce separate cache entries', () => {
    const cache = new Map<string, QualityGateResult>();
    evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80, cache);
    evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'aggressive', 0.80, cache);
    expect(cache.size).toBe(2);
  });

  it('different floors produce separate cache entries', () => {
    const cache = new Map<string, QualityGateResult>();
    evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80, cache);
    evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.90, cache);
    expect(cache.size).toBe(2);
  });

  it('without cache, two calls with same args return equal but different objects', () => {
    const r1 = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80);
    const r2 = evaluateQualityGate(TS_ORIGINAL, TS_MEDIUM, makeProfile(), 'medium', 0.80);
    // Not the same reference.
    expect(r1).not.toBe(r2);
    // But same content.
    expect(r1.score).toBe(r2.score);
    expect(r1.passed).toBe(r2.passed);
  });

  it('cache hit returns correct pass/fail result', () => {
    const cache = new Map<string, QualityGateResult>();
    // First call: should fail (mangled output).
    const r1 = evaluateQualityGate(TS_ORIGINAL, TS_MANGLED, makeProfile(), 'aggressive', 0.80, cache);
    expect(r1.passed).toBe(false);
    // Cache hit: must still return failed.
    const r2 = evaluateQualityGate(TS_ORIGINAL, TS_MANGLED, makeProfile(), 'aggressive', 0.80, cache);
    expect(r2.passed).toBe(false);
    expect(r1).toBe(r2);
  });
});
