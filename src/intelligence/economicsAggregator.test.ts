import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { EconomicsAggregator } from './economicsAggregator';
import type { OptimizationReceipt } from '../types';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tmpLedger(): string {
  return path.join(os.tmpdir(), `shanaxon_test_ledger_${Date.now()}_${Math.random().toString(36).slice(2)}.json`);
}

function makeReceipt(overrides: Partial<OptimizationReceipt> = {}): OptimizationReceipt {
  return {
    timestamp: new Date().toISOString(),
    taskType: 'unknown',
    model: 'claude-sonnet-4',
    originalTokenEstimate: 1000,
    finalTokenEstimate: 700,
    compressionRatio: 0.7,
    savingsPct: 30,
    qualityGatePassed: true,
    qualityScore: 0.95,
    evidenceCompleteness: 1.0,
    itemsIncluded: 1,
    itemsSummarized: 0,
    itemsOmitted: 0,
    executionTimeMs: 50,
    warnings: [],
    baselineTotalCost: 0.003,
    tokenistTotalCost: 0.0021,
    absoluteSavings: 0.0009,
    optimizerCost: 0.00005,
    isEconomicallyEffective: true,
    economics: { optimizationDecision: 'OPTIMIZED', decisionReason: 'SAVINGS_ACCEPTED' },
    ...overrides,
  } as OptimizationReceipt;
}

function getAgg(): EconomicsAggregator {
  return EconomicsAggregator.getInstance();
}

// ─── Setup / teardown ─────────────────────────────────────────────────────────

beforeEach(() => {
  EconomicsAggregator._resetForTests();
});

afterEach(() => {
  EconomicsAggregator._resetForTests();
});

// ─── Unit tests ───────────────────────────────────────────────────────────────

describe('EconomicsAggregator — unit', () => {
  it('starts with an empty summary', () => {
    const ledger = tmpLedger();
    getAgg().setLedgerPathClean(ledger);
    const s = getAgg().getSummary();
    expect(s.requestCount).toBe(0);
    expect(s.netSavings).toBe(0);
  });

  it('accumulates records in memory synchronously', () => {
    const ledger = tmpLedger();
    getAgg().setLedgerPathClean(ledger);
    getAgg().recordReceipt(makeReceipt());
    getAgg().recordReceipt(makeReceipt());
    expect(getAgg().getRecords()).toHaveLength(2);
  });

  it('getSummary computes correct netSavings', () => {
    const ledger = tmpLedger();
    getAgg().setLedgerPathClean(ledger);
    getAgg().recordReceipt(makeReceipt({ baselineTotalCost: 0.01, tokenistTotalCost: 0.006, absoluteSavings: 0.004 }));
    getAgg().recordReceipt(makeReceipt({ baselineTotalCost: 0.02, tokenistTotalCost: 0.014, absoluteSavings: 0.006 }));
    const s = getAgg().getSummary();
    expect(s.requestCount).toBe(2);
    // baseline total 0.03 - tokenist total 0.02 = 0.01
    expect(s.netSavings).toBeCloseTo(0.01, 5);
    expect(s.optimizedRequestCount).toBe(2);
  });

  it('clear() empties the record list', () => {
    const ledger = tmpLedger();
    getAgg().setLedgerPathClean(ledger);
    getAgg().recordReceipt(makeReceipt());
    getAgg().clear();
    expect(getAgg().getRecords()).toHaveLength(0);
  });

  it('singleton returns the same instance', () => {
    expect(EconomicsAggregator.getInstance()).toBe(EconomicsAggregator.getInstance());
  });
});

// ─── Integration tests (concurrent writes + disk) ─────────────────────────────

describe('EconomicsAggregator — concurrent write safety', () => {
  it('10 concurrent recordReceiptAsync calls produce a valid JSON ledger', async () => {
    const ledger = tmpLedger();
    EconomicsAggregator._resetForTests();
    getAgg().setLedgerPathClean(ledger);

    // Fire 10 concurrent async writes.
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        getAgg().recordReceiptAsync(makeReceipt({ originalTokenEstimate: 1000 + i }))
      )
    );

    // Flush any debounced writes.
    await getAgg().flush();

    // The ledger file must exist and be valid JSON containing exactly 10 records.
    expect(fs.existsSync(ledger)).toBe(true);
    const raw = fs.readFileSync(ledger, 'utf-8');
    let parsed: unknown[];
    expect(() => { parsed = JSON.parse(raw); }).not.toThrow();
    expect((parsed! as unknown[]).length).toBe(10);
  }, 10_000);

  it('writes are debounced — multiple rapid calls produce a single disk write', async () => {
    const ledger = tmpLedger();
    EconomicsAggregator._resetForTests();
    getAgg().setLedgerPathClean(ledger);

    // Track how many times writeFile is called by watching the temp dir.
    let writeCount = 0;
    const origWriteFile = fs.promises.writeFile.bind(fs.promises);
    const spy = vi
      .spyOn(fs.promises, 'writeFile')
      .mockImplementation(async (p, data, enc) => {
        if (typeof p === 'string' && p.startsWith(os.tmpdir())) writeCount++;
        return origWriteFile(p, data, enc);
      });

    // Fire 5 rapid synchronous records — should debounce into 1 flush.
    for (let i = 0; i < 5; i++) {
      getAgg().recordReceipt(makeReceipt());
    }
    await getAgg().flush();

    spy.mockRestore();

    // The in-memory list should have 5 records.
    expect(getAgg().getRecords()).toHaveLength(5);
    // Debounce means only 1 actual disk write (the flush) rather than 5.
    expect(writeCount).toBeLessThanOrEqual(2); // at most 1 debounced + 1 explicit flush
  }, 10_000);

  it('ledger file is never left in a corrupt/partial state after concurrent writes', async () => {
    const ledger = tmpLedger();
    EconomicsAggregator._resetForTests();
    getAgg().setLedgerPathClean(ledger);

    // Write 20 records concurrently.
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        getAgg().recordReceiptAsync(makeReceipt({ originalTokenEstimate: 500 + i }))
      )
    );
    await getAgg().flush();

    // Parse must succeed — corrupt file would throw.
    const raw = fs.readFileSync(ledger, 'utf-8');
    expect(() => JSON.parse(raw)).not.toThrow();
    const records = JSON.parse(raw) as unknown[];
    expect(records.length).toBe(20);
  }, 15_000);
});
