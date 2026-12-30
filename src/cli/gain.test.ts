import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import {
  computeGainSummary,
  renderGainReport,
  renderGainGraph,
  runGain,
  type GainSummary,
} from './gain';
import type { TelemetryRecord } from '../types';
import { ModelPricingRegistry } from '../intelligence/economicsEngine';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tmpDir(): string {
  const d = path.join(os.tmpdir(), `shanaxon_gain_test_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function isoDate(daysAgo: number): string {
  // Always use UTC noon to avoid timezone boundary crossings.
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(12, 0, 0, 0);
  return d.toISOString();
}

function makeRecord(overrides: Partial<TelemetryRecord> = {}): TelemetryRecord {
  return {
    timestamp: isoDate(0), // today
    filePath: 'src/example.ts',
    rawTokens: 1000,
    compressedTokens: 600,
    tier: 'medium' as any,
    savingsPct: 40.0,
    latencyMs: 50,
    ...overrides,
  };
}

function writeRecords(dir: string, records: TelemetryRecord[], filename = 'telemetry_ledger.json'): string {
  const p = path.join(dir, filename);
  fs.writeFileSync(p, JSON.stringify(records, null, 2), 'utf-8');
  return p;
}

// ─── Unit: computeGainSummary ─────────────────────────────────────────────────

describe('computeGainSummary — unit', () => {
  it('returns zero-state for empty records', () => {
    const s = computeGainSummary([], '/fake/ledger.json');
    expect(s.tokensSaved).toBe(0);
    expect(s.totalFilesCompressed).toBe(0);
    expect(s.avgReductionPct).toBe(0);
    expect(s.recordCount).toBe(0);
  });

  it('computes correct tokensSaved', () => {
    const records = [
      makeRecord({ rawTokens: 1000, compressedTokens: 600 }),
      makeRecord({ rawTokens: 500, compressedTokens: 300 }),
    ];
    const s = computeGainSummary(records, '/fake/ledger.json');
    expect(s.tokensSaved).toBe(600);
    expect(s.totalBaselineTokens).toBe(1500);
    expect(s.totalOptimizedTokens).toBe(900);
  });

  it('avgReductionPct is calculated correctly', () => {
    const records = [
      makeRecord({ rawTokens: 1000, compressedTokens: 500, savingsPct: 50 }),
      makeRecord({ rawTokens: 1000, compressedTokens: 700, savingsPct: 30 }),
    ];
    const s = computeGainSummary(records, '/fake/ledger.json');
    // total saved = 800 / 2000 = 40%
    expect(s.avgReductionPct).toBe(40.0);
  });

  it('tokensSaved is never negative', () => {
    // compressedTokens > rawTokens should produce 0
    const records = [makeRecord({ rawTokens: 100, compressedTokens: 200 })];
    const s = computeGainSummary(records, '/fake/ledger.json');
    expect(s.tokensSaved).toBe(0);
  });

  it('--today filter only includes records from today', () => {
    const records = [
      makeRecord({ timestamp: isoDate(0), rawTokens: 1000, compressedTokens: 600 }),
      makeRecord({ timestamp: isoDate(3), rawTokens: 2000, compressedTokens: 1000 }),
    ];
    const s = computeGainSummary(records, '/fake/ledger.json', { today: true });
    expect(s.tokensSaved).toBe(400);
    expect(s.recordCount).toBe(1);
  });

  it('--week filter includes last 7 days only', () => {
    const records = [
      makeRecord({ timestamp: isoDate(0), rawTokens: 1000, compressedTokens: 700 }),  // today
      makeRecord({ timestamp: isoDate(5), rawTokens: 1000, compressedTokens: 600 }),  // 5 days ago
      makeRecord({ timestamp: isoDate(10), rawTokens: 1000, compressedTokens: 500 }), // 10 days ago (excluded)
    ];
    const s = computeGainSummary(records, '/fake/ledger.json', { week: true });
    expect(s.recordCount).toBe(2);
    expect(s.tokensSaved).toBe(700); // 300 + 400
  });

  it('topFiles picks the file with the most tokens saved', () => {
    const records = [
      makeRecord({ filePath: 'src/big.ts', rawTokens: 5000, compressedTokens: 1000, savingsPct: 80 }),
      makeRecord({ filePath: 'src/small.ts', rawTokens: 200, compressedTokens: 180, savingsPct: 10 }),
    ];
    const s = computeGainSummary(records, '/fake/ledger.json');
    expect(s.topFiles[0].filePath).toBe('src/big.ts');
    expect(s.topFiles[0].tokensSaved).toBe(4000);
  });

  it('topFiles deduplicates by filePath keeping best reduction', () => {
    const records = [
      makeRecord({ filePath: 'src/a.ts', rawTokens: 1000, compressedTokens: 600, savingsPct: 40 }),
      makeRecord({ filePath: 'src/a.ts', rawTokens: 1000, compressedTokens: 300, savingsPct: 70 }),
    ];
    const s = computeGainSummary(records, '/fake/ledger.json');
    const aEntry = s.topFiles.find((f) => f.filePath === 'src/a.ts');
    expect(aEntry).toBeDefined();
    expect(aEntry!.reductionPct).toBe(70); // kept best
  });

  it('dailyBuckets groups records by date', () => {
    const records = [
      makeRecord({ timestamp: isoDate(0), rawTokens: 1000, compressedTokens: 600 }),
      makeRecord({ timestamp: isoDate(0), rawTokens: 500, compressedTokens: 300 }),
      makeRecord({ timestamp: isoDate(1), rawTokens: 800, compressedTokens: 400 }),
    ];
    const s = computeGainSummary(records, '/fake/ledger.json');
    const today = s.dailyBuckets.find((b) => b.tokensSaved === 600);
    // today bucket: (1000-600) + (500-300) = 400 + 200 = 600
    expect(today).toBeDefined();
    expect(today!.filesCompressed).toBe(2);
  });

  it('todayTokensSaved and weekTokensSaved computed from full records regardless of filter', () => {
    // Use explicit ISO timestamps to avoid timezone boundary issues.
    const todayIso = new Date().toISOString().slice(0, 10) + 'T12:00:00.000Z';
    const fiveDaysAgoIso = (() => {
      const d = new Date(); d.setDate(d.getDate() - 5);
      return d.toISOString().slice(0, 10) + 'T12:00:00.000Z';
    })();
    const records: TelemetryRecord[] = [
      makeRecord({ timestamp: todayIso, rawTokens: 1000, compressedTokens: 600 }),
      makeRecord({ timestamp: fiveDaysAgoIso, rawTokens: 1000, compressedTokens: 700 }),
    ];
    // Even with --today filter, todayTokensSaved/weekTokensSaved come from full records
    const s = computeGainSummary(records, '/fake/ledger.json', { today: true });
    expect(s.todayTokensSaved).toBe(400);
    expect(s.weekTokensSaved).toBe(400 + 300); // today + 5 days ago
  });

  it('no cost estimate when model is not provided', () => {
    const records = [makeRecord()];
    const s = computeGainSummary(records, '/fake/ledger.json');
    expect(s.estimatedCostSavedUsd).toBeNull();
    expect(s.pricingModel).toBeNull();
  });

  it('computes cost estimate for a known non-stale model', () => {
    const records = [makeRecord({ rawTokens: 1_000_000, compressedTokens: 700_000 })];
    const reg = ModelPricingRegistry.getInstance();
    reg.registerPricing({
      provider: 'test',
      model: 'test-gain-model',
      inputCostPerMillion: 2.0,
      outputCostPerMillion: 8.0,
      currency: 'USD',
      effectiveFrom: new Date().toISOString().slice(0, 10),
      pricingKnown: true,
    });
    const s = computeGainSummary(records, '/fake/ledger.json', { model: 'test-gain-model' });
    expect(s.estimatedCostSavedUsd).not.toBeNull();
    // 300k tokens saved × $2.00/1M = $0.60
    expect(s.estimatedCostSavedUsd!).toBeCloseTo(0.6, 2);
    expect(s.pricingStale).toBe(false);
  });

  it('suppresses cost estimate for a stale model', () => {
    const reg = ModelPricingRegistry.getInstance();
    const staleDate = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    reg.registerPricing({
      provider: 'test',
      model: 'test-stale-gain',
      inputCostPerMillion: 2.0,
      outputCostPerMillion: 8.0,
      currency: 'USD',
      effectiveFrom: staleDate,
      pricingKnown: true,
    });
    const records = [makeRecord({ rawTokens: 1000, compressedTokens: 700 })];
    const s = computeGainSummary(records, '/fake/ledger.json', { model: 'test-stale-gain' });
    expect(s.estimatedCostSavedUsd).toBeNull();
    expect(s.pricingStale).toBe(true);
    expect(s.stalenessWarning).not.toBeNull();
  });
});

// ─── Unit: renderGainReport ───────────────────────────────────────────────────

describe('renderGainReport — unit', () => {
  it('contains "Tokens saved" line', () => {
    const summary = computeGainSummary([makeRecord()], '/fake/ledger.json');
    const text = renderGainReport(summary);
    expect(text).toContain('Tokens saved');
  });

  it('contains "Files compressed" line', () => {
    const summary = computeGainSummary([makeRecord()], '/fake/ledger.json');
    const text = renderGainReport(summary);
    expect(text).toContain('Files compressed');
  });

  it('shows no-data line for cost estimate when model is not set', () => {
    const summary = computeGainSummary([makeRecord()], '/fake/ledger.json');
    const text = renderGainReport(summary);
    expect(text).toContain('shanaxon gain --model');
  });

  it('shows staleness warning when pricing is stale', () => {
    const summary: GainSummary = {
      totalFilesCompressed: 5,
      totalBaselineTokens: 1000,
      totalOptimizedTokens: 700,
      tokensSaved: 300,
      avgReductionPct: 30,
      estimatedCostSavedUsd: null,
      pricingModel: 'claude-sonnet-4',
      pricingStale: true,
      stalenessWarning: 'Pricing for claude-sonnet-4 may be outdated (last updated 2024-01-01).',
      todayTokensSaved: 300,
      todayFilesCompressed: 5,
      weekTokensSaved: 300,
      weekFilesCompressed: 5,
      topFiles: [],
      dailyBuckets: [],
      recordCount: 5,
      ledgerPath: '/fake/ledger.json',
    };
    const text = renderGainReport(summary);
    expect(text).toContain('pricing stale');
  });

  it('renders top files section when topFiles is non-empty', () => {
    const records = [
      makeRecord({ filePath: 'src/server.ts', rawTokens: 2000, compressedTokens: 600, savingsPct: 70 }),
    ];
    const summary = computeGainSummary(records, '/fake/ledger.json');
    const text = renderGainReport(summary);
    expect(text).toContain('server.ts');
    expect(text).toContain('Top files');
  });

  it('shows graph section when --graph is true', () => {
    const records = [makeRecord()];
    const summary = computeGainSummary(records, '/fake/ledger.json');
    const text = renderGainReport(summary, { graph: true });
    expect(text).toContain('Daily savings');
  });

  it('always includes disclaimer about BPE and pricing', () => {
    const summary = computeGainSummary([makeRecord()], '/fake/ledger.json');
    const text = renderGainReport(summary);
    expect(text).toMatch(/BPE|heuristic/i);
    expect(text).toContain('not provider-billed');
  });
});

// ─── Unit: renderGainGraph ────────────────────────────────────────────────────

describe('renderGainGraph — unit', () => {
  it('returns no-data message for empty buckets', () => {
    expect(renderGainGraph([])).toContain('no data');
  });

  it('renders one line per bucket', () => {
    const buckets = [
      { date: '2026-12-20', tokensSaved: 1000, filesCompressed: 3 },
      { date: '2026-12-21', tokensSaved: 2000, filesCompressed: 5 },
    ];
    const text = renderGainGraph(buckets);
    const lines = text.trim().split('\n').filter((l) => l.trim());
    expect(lines.length).toBe(2);
  });

  it('shows the date portion in each line', () => {
    const buckets = [{ date: '2026-12-22', tokensSaved: 500, filesCompressed: 2 }];
    const text = renderGainGraph(buckets);
    expect(text).toContain('12-22');
  });

  it('shows K suffix for token count', () => {
    const buckets = [{ date: '2026-12-22', tokensSaved: 15000, filesCompressed: 5 }];
    const text = renderGainGraph(buckets);
    expect(text).toContain('K');
  });
});

// ─── Integration: runGain with real ledger file ───────────────────────────────

describe('runGain — integration', () => {
  let dir: string;
  let origArgv: string[];
  let capturedOutput: string;
  let origLog: typeof console.log;

  beforeEach(() => {
    dir = tmpDir();
    origArgv = process.argv;
    origLog = console.log;
    capturedOutput = '';
    console.log = (...args: any[]) => {
      capturedOutput += args.join(' ') + '\n';
    };
  });

  afterEach(() => {
    process.argv = origArgv;
    console.log = origLog;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('shows zero-state message when ledger does not exist', async () => {
    // Point to a non-existent ledger by using workspace mode on empty dir
    await runGain(['--workspace', '--root', dir]);
    expect(capturedOutput).toContain('No data yet');
  }, 10_000);

  it('shows savings summary with real ledger', async () => {
    const records: TelemetryRecord[] = [
      makeRecord({ rawTokens: 2000, compressedTokens: 1000, filePath: path.join(dir, 'src/a.ts') }),
      makeRecord({ rawTokens: 1000, compressedTokens: 600, filePath: path.join(dir, 'src/b.ts') }),
    ];
    writeRecords(dir, records);

    await runGain(['--workspace', '--root', dir]);
    expect(capturedOutput).toContain('Tokens saved');
    expect(capturedOutput).toContain('1,400'); // 1000+400 = 1400 tokens saved
  }, 10_000);

  it('--json flag outputs valid JSON', async () => {
    const records: TelemetryRecord[] = [makeRecord({ rawTokens: 500, compressedTokens: 300 })];
    writeRecords(dir, records);

    await runGain(['--workspace', '--root', dir, '--json']);
    let parsed: any;
    expect(() => { parsed = JSON.parse(capturedOutput); }).not.toThrow();
    expect(parsed.tokensSaved).toBe(200);
    expect(typeof parsed.avgReductionPct).toBe('number');
  }, 10_000);

  it('--today filters to only today records', async () => {
    const records: TelemetryRecord[] = [
      makeRecord({ timestamp: isoDate(0), rawTokens: 1000, compressedTokens: 600 }),
      makeRecord({ timestamp: isoDate(5), rawTokens: 2000, compressedTokens: 1000 }),
    ];
    writeRecords(dir, records);

    await runGain(['--workspace', '--root', dir, '--today']);
    expect(capturedOutput).toContain('today');
    // Should show 400 tokens (today only), not 1400 (all time)
    expect(capturedOutput).toContain('400');
  }, 10_000);

  it('--graph includes "Daily savings" section', async () => {
    const records: TelemetryRecord[] = [makeRecord()];
    writeRecords(dir, records);

    await runGain(['--workspace', '--root', dir, '--graph']);
    expect(capturedOutput).toContain('Daily savings');
  }, 10_000);
});
