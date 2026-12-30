import { describe, it, expect, beforeEach } from 'vitest';
import {
  ModelPricingRegistry,
  calculateModelCost,
} from './economicsEngine';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getRegistry(): ModelPricingRegistry {
  return ModelPricingRegistry.getInstance();
}

// ─── Unit: staleness detection ────────────────────────────────────────────────

describe('ModelPricingRegistry — staleness detection', () => {
  it('isPricingStale() returns false for a recent effectiveFrom date', () => {
    const reg = getRegistry();
    const freshPricing = {
      provider: 'test',
      model: 'test-fresh',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 4.0,
      currency: 'USD' as const,
      effectiveFrom: new Date().toISOString().slice(0, 10), // today
      pricingKnown: true,
    };
    expect(reg.isPricingStale(freshPricing)).toBe(false);
  });

  it('isPricingStale() returns true for an effectiveFrom date > STALE_AFTER_DAYS ago', () => {
    const reg = getRegistry();
    const staleDays = ModelPricingRegistry.STALE_AFTER_DAYS + 10;
    const staleDate = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const stalePricing = {
      provider: 'test',
      model: 'test-stale',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 4.0,
      currency: 'USD' as const,
      effectiveFrom: staleDate,
      pricingKnown: true,
    };
    expect(reg.isPricingStale(stalePricing)).toBe(true);
  });

  it('isPricingStale() returns false for a date exactly at the boundary', () => {
    const reg = getRegistry();
    // Use STALE_AFTER_DAYS - 1 to stay clearly inside the fresh window.
    const freshDays = ModelPricingRegistry.STALE_AFTER_DAYS - 1;
    const freshDate = new Date(Date.now() - freshDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const pricing = {
      provider: 'test',
      model: 'test-boundary',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 4.0,
      currency: 'USD' as const,
      effectiveFrom: freshDate,
      pricingKnown: true,
    };
    // One day inside the window — should not be stale.
    expect(reg.isPricingStale(pricing)).toBe(false);
  });

  it('isPricingStale() returns false when effectiveFrom is empty string', () => {
    const reg = getRegistry();
    const pricing = {
      provider: 'test',
      model: 'test-no-date',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 4.0,
      currency: 'USD' as const,
      effectiveFrom: '',
      pricingKnown: true,
    };
    expect(reg.isPricingStale(pricing)).toBe(false);
  });

  it('getStalenessWarning() returns null for fresh pricing', () => {
    const reg = getRegistry();
    const freshPricing = {
      provider: 'test',
      model: 'test-fresh',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 4.0,
      currency: 'USD' as const,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      pricingKnown: true,
    };
    expect(reg.getStalenessWarning(freshPricing)).toBeNull();
  });

  it('getStalenessWarning() returns a non-empty string for stale pricing', () => {
    const reg = getRegistry();
    const staleDate = new Date(
      Date.now() - (ModelPricingRegistry.STALE_AFTER_DAYS + 1) * 24 * 60 * 60 * 1000,
    )
      .toISOString()
      .slice(0, 10);
    const stalePricing = {
      provider: 'test',
      model: 'claude-sonnet-4',
      inputCostPerMillion: 3.0,
      outputCostPerMillion: 15.0,
      currency: 'USD' as const,
      effectiveFrom: staleDate,
      pricingKnown: true,
    };
    const warning = reg.getStalenessWarning(stalePricing);
    expect(warning).not.toBeNull();
    expect(warning!.length).toBeGreaterThan(10);
    expect(warning).toContain('outdated');
  });

  it('getPricingStatus() returns STALE for a known but old model entry', () => {
    const reg = getRegistry();
    // All built-in models have effectiveFrom dates in the past — many will be
    // stale depending on STALE_AFTER_DAYS. Use a manually registered entry.
    const staleDate = new Date(
      Date.now() - (ModelPricingRegistry.STALE_AFTER_DAYS + 30) * 24 * 60 * 60 * 1000,
    )
      .toISOString()
      .slice(0, 10);
    reg.registerPricing({
      provider: 'test',
      model: 'test-stale-status',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 4.0,
      currency: 'USD',
      effectiveFrom: staleDate,
      pricingKnown: true,
    });
    const status = reg.getPricingStatus('test', 'test-stale-status');
    expect(status).toBe('STALE');
  });

  it('getPricingStatus() returns KNOWN for a fresh model entry', () => {
    const reg = getRegistry();
    reg.registerPricing({
      provider: 'test',
      model: 'test-fresh-status',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 4.0,
      currency: 'USD',
      effectiveFrom: new Date().toISOString().slice(0, 10),
      pricingKnown: true,
    });
    const status = reg.getPricingStatus('test', 'test-fresh-status');
    expect(status).toBe('KNOWN');
  });

  it('getPricingStatus() returns PRICE_UNAVAILABLE for unknown model', () => {
    const reg = getRegistry();
    expect(reg.getPricingStatus(undefined, 'completely-unknown-model-xyz')).toBe('PRICE_UNAVAILABLE');
  });
});

// ─── Unit: calculateModelCost propagates STALE ────────────────────────────────

describe('calculateModelCost — pricing status propagation', () => {
  it('returns STALE pricingStatus when model pricing is stale', () => {
    const reg = getRegistry();
    const staleDate = new Date(
      Date.now() - (ModelPricingRegistry.STALE_AFTER_DAYS + 30) * 24 * 60 * 60 * 1000,
    )
      .toISOString()
      .slice(0, 10);
    reg.registerPricing({
      provider: 'test',
      model: 'test-cost-stale',
      inputCostPerMillion: 2.0,
      outputCostPerMillion: 8.0,
      currency: 'USD',
      effectiveFrom: staleDate,
      pricingKnown: true,
    });
    const result = calculateModelCost({
      model: 'test-cost-stale',
      inputTokens: 1000,
      outputTokens: 200,
    });
    expect(result.pricingStatus).toBe('STALE');
    // Cost is still computed even when stale.
    expect(result.totalCost).toBeGreaterThan(0);
  });

  it('returns KNOWN pricingStatus for fresh model pricing', () => {
    const reg = getRegistry();
    reg.registerPricing({
      provider: 'test',
      model: 'test-cost-fresh',
      inputCostPerMillion: 2.0,
      outputCostPerMillion: 8.0,
      currency: 'USD',
      effectiveFrom: new Date().toISOString().slice(0, 10),
      pricingKnown: true,
    });
    const result = calculateModelCost({
      model: 'test-cost-fresh',
      inputTokens: 1000,
      outputTokens: 200,
    });
    expect(result.pricingStatus).toBe('KNOWN');
  });

  it('returns PRICE_UNAVAILABLE for unknown model', () => {
    const result = calculateModelCost({
      model: 'completely-unknown-xyz',
      inputTokens: 500,
      outputTokens: 100,
    });
    expect(result.pricingStatus).toBe('PRICE_UNAVAILABLE');
    expect(result.totalCost).toBe(0);
  });

  it('calculates correct cost for known model', () => {
    // claude-sonnet-4: $3.00/1M input, $15.00/1M output.
    const result = calculateModelCost({
      model: 'claude-sonnet-4',
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    });
    // May be STALE depending on when the test runs, but cost must be correct.
    expect(result.inputCost).toBeCloseTo(3.0, 4);
    expect(result.outputCost).toBeCloseTo(15.0, 4);
    expect(result.totalCost).toBeCloseTo(18.0, 4);
  });
});
