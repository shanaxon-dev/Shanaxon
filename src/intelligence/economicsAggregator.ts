import { promises as fs } from 'fs';
import * as path from 'path';
import { EconomicEvaluation, OptimizationReceipt } from '../types';

export interface CumulativeEconomics {
  baselineSpend: number;
  tokenistSpend: number;
  optimizerSpend: number;
  netSavings: number;
  savingsPercent: number;
  requestCount: number;
  optimizedRequestCount: number;
  abstainedRequestCount: number;
  economicallyEffectiveRate: number;
  averageSavings: number;
  medianSavings: number;
  retryRate: number;
}

/**
 * Aggregates economic evaluations across requests for telemetry reporting.
 * Uses a serialized async write queue with atomic temp-file rename to prevent
 * concurrent ledger corruption — matching the pattern used by MetricsCollector.
 */
export class EconomicsAggregator {
  private static instance: EconomicsAggregator;
  private records: OptimizationReceipt[] = [];
  private ledgerPath: string = path.resolve(process.cwd(), '.shanaxon', 'economics_ledger.json');

  // Serialized write queue: each write waits for the previous to finish.
  private static writeQueues = new Map<string, Promise<void>>();

  // Debounce: batch rapid writes within this window (ms) into a single flush.
  private static DEBOUNCE_MS = 500;
  private static pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private static pendingResolvers = new Map<string, Array<() => void>>();

  private constructor() {
    // Do NOT auto-load on construction. setLedgerPath() triggers an explicit
    // load when the caller is ready. This prevents the constructor's queue
    // load from racing with test setup that calls setLedgerPathClean().
  }

  public static getInstance(): EconomicsAggregator {
    if (!EconomicsAggregator.instance) {
      EconomicsAggregator.instance = new EconomicsAggregator();
    }
    return EconomicsAggregator.instance;
  }

  // ─── Internal queue helpers ────────────────────────────────────────────────

  private enqueueWrite(task: () => Promise<void>): Promise<void> {
    const key = this.ledgerPath;
    const prev = EconomicsAggregator.writeQueues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    EconomicsAggregator.writeQueues.set(key, next);
    return next;
  }

  /**
   * Debounced flush: batches multiple rapid recordReceipt calls within
   * DEBOUNCE_MS into a single disk write, then resolves all waiters.
   */
  private scheduleDebouncedFlush(): Promise<void> {
    return new Promise<void>((resolve) => {
      const key = this.ledgerPath;

      // Collect resolver so all callers for this batch get notified when done.
      if (!EconomicsAggregator.pendingResolvers.has(key)) {
        EconomicsAggregator.pendingResolvers.set(key, []);
      }
      EconomicsAggregator.pendingResolvers.get(key)!.push(resolve);

      // Reset or start the debounce timer.
      const existing = EconomicsAggregator.pendingTimers.get(key);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(() => {
        EconomicsAggregator.pendingTimers.delete(key);
        const resolvers = EconomicsAggregator.pendingResolvers.get(key) ?? [];
        EconomicsAggregator.pendingResolvers.delete(key);

        this.enqueueWrite(() => this.flushToDisk()).then(() => {
          for (const r of resolvers) r();
        }).catch(() => {
          for (const r of resolvers) r(); // resolve even on error so callers don't hang
        });
      }, EconomicsAggregator.DEBOUNCE_MS);

      EconomicsAggregator.pendingTimers.set(key, timer);
    });
  }

  private queueLoad(): void {
    // Enqueue the initial load so subsequent writes see the restored records.
    this.enqueueWrite(() => this.loadFromDiskAsync());
  }

  // ─── Disk I/O ──────────────────────────────────────────────────────────────

  private async loadFromDiskAsync(): Promise<void> {
    try {
      const raw = await fs.readFile(this.ledgerPath, 'utf-8');
      this.records = JSON.parse(raw);
    } catch {
      // File absent or malformed — start fresh.
      this.records = [];
    }
  }

  private async flushToDisk(): Promise<void> {
    try {
      const dir = path.dirname(this.ledgerPath);
      await fs.mkdir(dir, { recursive: true });

      // Atomic write: write to a temp file, then rename into place.
      const tmpPath = `${this.ledgerPath}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
      try {
        await fs.writeFile(tmpPath, JSON.stringify(this.records, null, 2), 'utf-8');
        await fs.rename(tmpPath, this.ledgerPath);
      } catch (writeErr) {
        await fs.unlink(tmpPath).catch(() => {});
        throw writeErr;
      }
    } catch {
      // Persist failures are non-fatal — in-memory records are still valid.
    }
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  public recordReceipt(receipt: OptimizationReceipt): void {
    this.records.push(receipt);
    // Fire-and-forget debounced flush — does not block the caller.
    this.scheduleDebouncedFlush().catch(() => {});
  }

  /**
   * Awaitable version for tests and shutdown hooks — waits for the debounced
   * flush to complete before resolving.
   */
  public async recordReceiptAsync(receipt: OptimizationReceipt): Promise<void> {
    this.records.push(receipt);
    await this.scheduleDebouncedFlush();
  }

  public getSummary(): CumulativeEconomics {
    if (this.records.length === 0) {
      return {
        baselineSpend: 0,
        tokenistSpend: 0,
        optimizerSpend: 0,
        netSavings: 0,
        savingsPercent: 0,
        requestCount: 0,
        optimizedRequestCount: 0,
        abstainedRequestCount: 0,
        economicallyEffectiveRate: 0,
        averageSavings: 0,
        medianSavings: 0,
        retryRate: 0,
      };
    }

    let baselineSpend = 0;
    let tokenistSpend = 0;
    let optimizerSpend = 0;
    let optimizedCount = 0;
    let abstainedCount = 0;
    let effectiveCount = 0;
    const savingsList: number[] = [];
    let retryCount = 0;

    for (const r of this.records) {
      const bCost = r.baselineTotalCost || 0;
      const tCost = r.tokenistTotalCost || 0;
      const optCost = r.optimizerCost || 0;
      const savings = r.absoluteSavings || 0;

      baselineSpend += bCost;
      tokenistSpend += tCost;
      optimizerSpend += optCost;
      savingsList.push(savings);

      const decision = r.economics?.optimizationDecision;
      if (decision === 'OPTIMIZED') {
        optimizedCount++;
      } else if (decision === 'BASELINE' || decision === 'ABSTAINED') {
        abstainedCount++;
      }

      if (r.isEconomicallyEffective) {
        effectiveCount++;
      }

      if (r.economics?.actual?.optimized.retryCost && r.economics.actual.optimized.retryCost > 0) {
        retryCount++;
      }
    }

    const netSavings = parseFloat((baselineSpend - tokenistSpend).toFixed(6));
    const savingsPercent = baselineSpend > 0 ? parseFloat(((netSavings / baselineSpend) * 100).toFixed(2)) : 0;
    const averageSavings = parseFloat((netSavings / this.records.length).toFixed(6));

    savingsList.sort((a, b) => a - b);
    const mid = Math.floor(savingsList.length / 2);
    const medianSavings =
      savingsList.length % 2 !== 0
        ? savingsList[mid]
        : (savingsList[mid - 1] + savingsList[mid]) / 2;

    return {
      baselineSpend: parseFloat(baselineSpend.toFixed(6)),
      tokenistSpend: parseFloat(tokenistSpend.toFixed(6)),
      optimizerSpend: parseFloat(optimizerSpend.toFixed(6)),
      netSavings,
      savingsPercent,
      requestCount: this.records.length,
      optimizedRequestCount: optimizedCount,
      abstainedRequestCount: abstainedCount,
      economicallyEffectiveRate: parseFloat(((effectiveCount / this.records.length) * 100).toFixed(1)),
      averageSavings,
      medianSavings: parseFloat(medianSavings.toFixed(6)),
      retryRate: parseFloat(((retryCount / this.records.length) * 100).toFixed(1)),
    };
  }

  public getRecords(): OptimizationReceipt[] {
    return [...this.records];
  }

  public clear(): void {
    this.records = [];
    this.scheduleDebouncedFlush().catch(() => {});
  }

  public setLedgerPath(customPath: string): void {
    this.ledgerPath = customPath;
    // Only reload from disk if the new path exists; otherwise start fresh.
    // The load is queued after any pending writes so records are not lost.
    this.queueLoad();
  }

  /**
   * Sets ledger path without triggering a disk load.
   * Use in tests when you want a clean slate at a specific path.
   */
  public setLedgerPathClean(customPath: string): void {
    this.ledgerPath = customPath;
  }

  /**
   * Flush immediately — use in process exit handlers or tests.
   */
  public async flush(): Promise<void> {
    await this.enqueueWrite(() => this.flushToDisk());
  }

  /** Resets singleton state — for testing only. */
  public static _resetForTests(): void {
    EconomicsAggregator.instance = undefined as unknown as EconomicsAggregator;
    EconomicsAggregator.writeQueues.clear();
    EconomicsAggregator.pendingTimers.clear();
    EconomicsAggregator.pendingResolvers.clear();
  }
}
