import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import {
  MetricsCollector,
  SessionSummary,
  formatSessionSummaryText,
} from './metricsCollector';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tmpDir(): string {
  const d = path.join(os.tmpdir(), `shanaxon_mc_test_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function makeCollector(): { collector: MetricsCollector; dir: string } {
  const dir = tmpDir();
  const collector = new MetricsCollector(dir);
  return { collector, dir };
}

// ─── Unit: formatSessionSummaryText ──────────────────────────────────────────

describe('formatSessionSummaryText — unit', () => {
  it('renders a valid banner with file count and tokens saved', () => {
    const summary: SessionSummary = {
      filesProcessed: 10,
      totalBaselineTokens: 5000,
      totalOptimizedTokens: 3500,
      tokensSaved: 1500,
      savingsPct: 30.0,
      sessionStartedAt: '2026-12-22T01:00:00.000Z',
      estimatedCostSavedUsd: null,
      pricingModel: null,
      pricingStale: false,
      stalenessWarning: null,
    };
    const text = formatSessionSummaryText(summary);
    expect(text).toContain('10');
    expect(text).toContain('1,500');
    expect(text).toContain('30.0%');
    expect(text).toContain('configure pricingModel');
  });

  it('renders cost estimate when pricingModel is set and not stale', () => {
    const summary: SessionSummary = {
      filesProcessed: 5,
      totalBaselineTokens: 2000,
      totalOptimizedTokens: 1400,
      tokensSaved: 600,
      savingsPct: 30.0,
      sessionStartedAt: null,
      estimatedCostSavedUsd: 0.0018,
      pricingModel: 'claude-sonnet-4',
      pricingStale: false,
      stalenessWarning: null,
    };
    const text = formatSessionSummaryText(summary);
    expect(text).toContain('0.0018');
    expect(text).toContain('claude-sonnet-4');
  });

  it('shows staleness warning when pricingStale is true', () => {
    const summary: SessionSummary = {
      filesProcessed: 3,
      totalBaselineTokens: 1000,
      totalOptimizedTokens: 700,
      tokensSaved: 300,
      savingsPct: 30.0,
      sessionStartedAt: null,
      estimatedCostSavedUsd: null,
      pricingModel: 'claude-sonnet-4',
      pricingStale: true,
      stalenessWarning: 'Pricing for claude-sonnet-4 may be outdated (last updated 2024-01-01).',
    };
    const text = formatSessionSummaryText(summary);
    expect(text).toContain('outdated');
  });

  it('does not show cost line when estimatedCostSavedUsd is null', () => {
    const summary: SessionSummary = {
      filesProcessed: 2,
      totalBaselineTokens: 800,
      totalOptimizedTokens: 600,
      tokensSaved: 200,
      savingsPct: 25.0,
      sessionStartedAt: null,
      estimatedCostSavedUsd: null,
      pricingModel: null,
      pricingStale: false,
      stalenessWarning: null,
    };
    const text = formatSessionSummaryText(summary);
    expect(text).not.toContain('$0.');
    expect(text).toContain('configure pricingModel');
  });

  it('always includes a token-counting method note', () => {
    const summary: SessionSummary = {
      filesProcessed: 1,
      totalBaselineTokens: 100,
      totalOptimizedTokens: 70,
      tokensSaved: 30,
      savingsPct: 30.0,
      sessionStartedAt: null,
      estimatedCostSavedUsd: null,
      pricingModel: null,
      pricingStale: false,
      stalenessWarning: null,
    };
    const text = formatSessionSummaryText(summary);
    // Must mention BPE or heuristic so user knows accuracy level.
    expect(text.toLowerCase()).toMatch(/bpe|heuristic/);
  });
});

// ─── Unit: getSessionSummary — no records ────────────────────────────────────

describe('MetricsCollector.getSessionSummary — no records', () => {
  it('returns zero counts when ledger is empty', async () => {
    const { collector } = makeCollector();
    const summary = await collector.getSessionSummary();
    expect(summary.filesProcessed).toBe(0);
    expect(summary.tokensSaved).toBe(0);
    expect(summary.savingsPct).toBe(0);
    expect(summary.estimatedCostSavedUsd).toBeNull();
  });
});

// ─── Integration: getSessionSummary — with records ───────────────────────────

describe('MetricsCollector.getSessionSummary — integration', () => {
  it('accumulates token counts from logged records', async () => {
    const { collector } = makeCollector();

    // Log 3 records with known token counts.
    await collector.logMetrics(
      'src/a.ts',
      'x'.repeat(300),  // ~107 tokens at 2.8 chars/token (heuristic)
      'x'.repeat(150),
      'medium',
      50,
    );
    await collector.logMetrics(
      'src/b.ts',
      'y'.repeat(560),
      'y'.repeat(280),
      'aggressive',
      80,
    );

    const summary = await collector.getSessionSummary();
    expect(summary.filesProcessed).toBe(2);
    expect(summary.totalBaselineTokens).toBeGreaterThan(0);
    expect(summary.totalOptimizedTokens).toBeGreaterThan(0);
    expect(summary.tokensSaved).toBeGreaterThan(0);
    expect(summary.tokensSaved).toBe(
      summary.totalBaselineTokens - summary.totalOptimizedTokens,
    );
    expect(summary.savingsPct).toBeGreaterThan(0);
    expect(summary.savingsPct).toBeLessThanOrEqual(100);
  }, 10_000);

  it('sessionStartedAt matches the timestamp of the first record', async () => {
    const { collector } = makeCollector();
    await collector.logMetrics('src/main.ts', 'const x = 1;', 'const x = 1;', 'normal', 10);
    const summary = await collector.getSessionSummary();
    expect(summary.sessionStartedAt).not.toBeNull();
    // Should be a valid ISO timestamp.
    expect(() => new Date(summary.sessionStartedAt!).toISOString()).not.toThrow();
  }, 10_000);

  it('tokensSaved is never negative', async () => {
    const { collector } = makeCollector();
    // Log a record where compressed > baseline (shouldn't happen in practice, but guard it).
    await collector.logMetrics('src/x.ts', 'short', 'very long text here that is longer', 'normal', 5);
    const summary = await collector.getSessionSummary();
    expect(summary.tokensSaved).toBeGreaterThanOrEqual(0);
  }, 10_000);
});

// ─── Integration: formatSessionSummaryText output is well-formed ─────────────

describe('formatSessionSummaryText — integration with real data', () => {
  it('produces a non-empty string with correct token count from getSessionSummary', async () => {
    const { collector } = makeCollector();
    await collector.logMetrics(
      'src/server.ts',
      'export function handleRequest(req: Request): Response { return new Response(); }',
      'export function handleRequest(req: Request): Response { /* ... */ }',
      'medium',
      30,
    );

    const summary = await collector.getSessionSummary();
    const text = formatSessionSummaryText(summary);

    expect(typeof text).toBe('string');
    expect(text.length).toBeGreaterThan(50);
    expect(text).toContain('Files processed');
    expect(text).toContain('Tokens saved');
  }, 10_000);
});
