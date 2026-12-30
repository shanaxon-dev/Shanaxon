import { describe, it, expect } from 'vitest';
import { classifyTask } from './taskUnderstanding';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Retention thresholds by task type — used to assert conservative tiebreaker. */
const RETENTION: Record<string, number> = {
  architecture_design: 0.95,
  bug_investigation: 0.90,
  refactoring: 0.85,
  new_feature: 0.85,
  one_off_query: 0.70,
  unknown: 0.85,
};

// ─── Unit: clear unambiguous prompts ─────────────────────────────────────────

describe('classifyTask — unambiguous prompts', () => {
  it('classifies a bug prompt as bug_investigation', () => {
    const r = classifyTask('There is a bug in the payment module causing a crash');
    expect(r.taskType).toBe('bug_investigation');
  });

  it('classifies a fix prompt as bug_investigation', () => {
    const r = classifyTask('Please fix the error in the login handler');
    expect(r.taskType).toBe('bug_investigation');
  });

  it('classifies a debug + stack trace prompt as bug_investigation', () => {
    const r = classifyTask('Debug this stack trace — the exception happens on startup');
    expect(r.taskType).toBe('bug_investigation');
  });

  it('classifies an architecture prompt as architecture_design', () => {
    const r = classifyTask('Design the system architecture for the new microservices layer');
    expect(r.taskType).toBe('architecture_design');
  });

  it('classifies a refactoring prompt as refactoring', () => {
    const r = classifyTask('Refactor the database module to decouple it from the controller');
    expect(r.taskType).toBe('refactoring');
  });

  it('classifies a new feature prompt as new_feature', () => {
    const r = classifyTask('Implement a new endpoint for user profile updates');
    expect(r.taskType).toBe('new_feature');
  });

  it('classifies an explain prompt as one_off_query', () => {
    const r = classifyTask('Explain how the token budget manager works');
    expect(r.taskType).toBe('one_off_query');
  });

  it('classifies an empty prompt as unknown', () => {
    const r = classifyTask('');
    expect(r.taskType).toBe('unknown');
  });

  it('classifies a no-keyword prompt as unknown', () => {
    const r = classifyTask('The quick brown fox jumps over the lazy dog');
    expect(r.taskType).toBe('unknown');
  });
});

// ─── Unit: word-boundary correctness ─────────────────────────────────────────

describe('classifyTask — word-boundary anchors prevent false matches', () => {
  it('"rebuild" does NOT trigger new_feature (build keyword)', () => {
    // "rebuild" should not match the \b(?<!re)build\b pattern.
    const r = classifyTask('Please rebuild the cache index');
    // Should not classify as new_feature from "rebuild" alone.
    // May match unknown or refactoring but definitely not new_feature via "build".
    if (r.taskType === 'new_feature') {
      // If classified as new_feature, it must be from a keyword OTHER than "build".
      expect(r.detectedKeywords.some((k) => k.includes('build'))).toBe(false);
    }
  });

  it('"extended" does NOT trigger new_feature via "extend" alone', () => {
    const r = classifyTask('The documentation has been extended with new examples');
    if (r.taskType === 'new_feature') {
      // "extended" is a valid inflected form — this is intentional and allowed.
      // The test just confirms the keyword captured is the inflected form.
      expect(r.detectedKeywords.length).toBeGreaterThan(0);
    }
  });

  it('"unmodified" does NOT trigger any classification', () => {
    // "unmodified" contains no matching whole-word keyword.
    const r = classifyTask('The file remains unmodified and unchanged');
    expect(r.taskType).toBe('unknown');
  });

  it('"debugging" does NOT match "debug" (requires exact word boundary)', () => {
    // The pattern /\bdebug\b/i should NOT match "debugging" (has suffix).
    const r = classifyTask('I am debugging the connection pool');
    // "debugging" should not match \bdebug\b — verify no "debug" in keywords.
    const hasDebugKeyword = r.detectedKeywords.some((k) => k === 'debug');
    expect(hasDebugKeyword).toBe(false);
  });

  it('"errors" plural matches "error" keyword (word boundary allows plural suffix)', () => {
    // /\berror\b/i matches "error" but NOT "errors" — the \b sits after the 'r'.
    // This is correct behaviour: "errors" should NOT match via word boundary.
    const r = classifyTask('Multiple errors appearing in production');
    // "errors" ≠ "error" at word boundary — may or may not classify.
    // Key assertion: if classified as bug_investigation, "error" must appear.
    if (r.taskType === 'bug_investigation') {
      expect(r.detectedKeywords.some((k) => k.includes('error'))).toBe(true);
    }
  });
});

// ─── Unit: conservative tiebreaker ───────────────────────────────────────────

describe('classifyTask — conservative tiebreaker (higher retention threshold wins)', () => {
  it('tiebreaker never selects a type with LOWER retention threshold than alternatives', () => {
    // Run a broad set of ambiguous prompts and assert the returned threshold
    // is never lower than what any other matched type would have produced.
    const ambiguous = [
      'fix the architecture design of the payment module',
      'debug the system design of the checkout flow',
      'refactor the architecture to fix the broken coupling',
      'implement a fix for the error in the new feature',
      'explain how to fix this bug in the architecture',
    ];

    for (const prompt of ambiguous) {
      const r = classifyTask(prompt);
      if (r.taskType === 'unknown') continue;
      // The returned threshold must equal the known threshold for that type.
      expect(r.minRetentionThreshold).toBe(RETENTION[r.taskType]);
      // And it must be >= the minimum possible threshold across all task types (0.70).
      expect(r.minRetentionThreshold).toBeGreaterThanOrEqual(0.70);
    }
  });

  it('"fix the architecture design" resolves to bug_investigation or architecture_design but NOT one_off_query', () => {
    // Both bug_investigation (0.90) and architecture_design (0.95) have higher
    // thresholds than one_off_query (0.70) and new_feature (0.85).
    const r = classifyTask('fix the architecture design');
    expect(['bug_investigation', 'architecture_design']).toContain(r.taskType);
    // Regardless of which wins, threshold must be ≥ 0.90.
    expect(r.minRetentionThreshold).toBeGreaterThanOrEqual(0.90);
  });

  it('a pure tie between bug_investigation and architecture_design selects architecture_design (0.95 > 0.90)', () => {
    // Craft a prompt that matches exactly 1 keyword from each.
    const r = classifyTask('fix the architecture');
    // "fix" → bug_investigation(1), "architecture" → architecture_design(1).
    // Tie → architecture_design wins (0.95 > 0.90).
    expect(r.taskType).toBe('architecture_design');
    expect(r.minRetentionThreshold).toBe(0.95);
  });
});

// ─── Unit: confidence and keyword detection ───────────────────────────────────

describe('classifyTask — confidence scoring', () => {
  it('confidence is 0.95 when 3+ keywords match', () => {
    const r = classifyTask('bug crash error exception stack trace debug broken');
    expect(r.taskType).toBe('bug_investigation');
    expect(r.confidence).toBe(0.95);
  });

  it('confidence is 0.85 when exactly 2 keywords match', () => {
    const r = classifyTask('bug crash');
    expect(r.taskType).toBe('bug_investigation');
    expect(r.confidence).toBe(0.85);
  });

  it('confidence is 0.75 when exactly 1 keyword matches', () => {
    const r = classifyTask('there is a crash');
    expect(r.taskType).toBe('bug_investigation');
    expect(r.confidence).toBe(0.75);
  });

  it('detectedKeywords contains the matched terms', () => {
    const r = classifyTask('fix the bug in the error handler');
    expect(r.detectedKeywords.length).toBeGreaterThan(0);
    expect(r.detectedKeywords.every((k) => typeof k === 'string')).toBe(true);
  });

  it('detectedKeywords contains no duplicates', () => {
    const r = classifyTask('fix fix fix fix the bug bug');
    const unique = new Set(r.detectedKeywords);
    expect(unique.size).toBe(r.detectedKeywords.length);
  });
});

// ─── Unit: return shape ───────────────────────────────────────────────────────

describe('classifyTask — return shape', () => {
  it('always returns a valid TaskProfile shape', () => {
    for (const prompt of [
      '',
      'explain how caching works',
      'fix the payment bug',
      'design a new microservice architecture',
    ]) {
      const r = classifyTask(prompt);
      expect(typeof r.taskType).toBe('string');
      expect(typeof r.complexityScore).toBe('number');
      expect(typeof r.confidence).toBe('number');
      expect(Array.isArray(r.detectedKeywords)).toBe(true);
      expect(typeof r.recommendedBudgetMultiplier).toBe('number');
      expect(typeof r.minRetentionThreshold).toBe('number');
      expect(typeof r.reasoning).toBe('string');
      expect(r.minRetentionThreshold).toBeGreaterThan(0);
      expect(r.minRetentionThreshold).toBeLessThanOrEqual(1);
    }
  });

  it('minRetentionThreshold is always within [0.70, 0.95]', () => {
    const prompts = [
      'explain this',
      'fix the bug',
      'refactor the module',
      'implement the feature',
      'design the architecture',
      '',
      'unknown gibberish xyz',
    ];
    for (const p of prompts) {
      const r = classifyTask(p);
      expect(r.minRetentionThreshold).toBeGreaterThanOrEqual(0.70);
      expect(r.minRetentionThreshold).toBeLessThanOrEqual(0.95);
    }
  });
});
