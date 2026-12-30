import { promises as fs } from 'fs';
import * as path from 'path';
import { TelemetryRecord } from '../types';
import { Tokenizer } from '../core/tokenizer';
import { ModelPricingRegistry } from '../intelligence/economicsEngine';
import { getConfig } from '../core/configLoader';

// ─── Session summary ──────────────────────────────────────────────────────────

/**
 * A simple, honest session-level summary.
 * Token counts use BPE when available, heuristic otherwise.
 * Cost estimate is optional — only shown when pricingModel is configured and
 * the pricing data is not stale.
 */
export interface SessionSummary {
  filesProcessed: number;
  totalBaselineTokens: number;
  totalOptimizedTokens: number;
  tokensSaved: number;
  savingsPct: number;
  sessionStartedAt: string | null;
  estimatedCostSavedUsd: number | null;
  pricingModel: string | null;
  pricingStale: boolean;
  stalenessWarning: string | null;
}

/**
 * Formats a SessionSummary into a clean multi-line banner string.
 * This is the primary output of `get_token_savings_report`.
 */
export function formatSessionSummaryText(summary: SessionSummary): string {
  const lines: string[] = [
    '───────────────────────────────────────────',
    ' Shanaxon session summary',
    '───────────────────────────────────────────',
    `  Files processed : ${summary.filesProcessed}`,
    `  Tokens saved    : ${summary.tokensSaved.toLocaleString()}  (${summary.savingsPct.toFixed(1)}%)`,
  ];

  if (summary.estimatedCostSavedUsd !== null && summary.pricingModel) {
    const registry = ModelPricingRegistry.getInstance();
    const pricing = registry.getPricing(undefined, summary.pricingModel);
    const rateLabel = pricing
      ? `$${pricing.inputCostPerMillion.toFixed(2)}/1M`
      : 'unknown rate';
    lines.push(
      `  Est. cost saved : ~$${summary.estimatedCostSavedUsd.toFixed(4)}  (${summary.pricingModel} ${rateLabel})`,
    );
    if (summary.pricingStale && summary.stalenessWarning) {
      lines.push(`  ⚠  ${summary.stalenessWarning}`);
    }
  } else if (summary.pricingStale && summary.stalenessWarning) {
    // Pricing is configured but stale — show the warning, skip cost figure.
    lines.push(`  Est. cost saved : (pricing data outdated — configure updated pricingModel for estimate)`);
    lines.push(`  ⚠  ${summary.stalenessWarning}`);
  } else {
    lines.push('  Est. cost saved : (configure pricingModel in .shanaxon.json for cost estimate)');
  }

  lines.push('───────────────────────────────────────────');
  lines.push(
    `  Token counts: BPE (cl100k_base) where available, heuristic fallback otherwise.`,
  );

  return lines.join('\n');
}

export class MetricsCollector {
  private static writeQueues = new Map<string, Promise<void>>();
  private ledgerPath: string;
  private globalLedgerPath: string;

  /** Global ledger path: ~/.shanaxon/global_ledger.json */
  static globalLedgerDir(): string {
    const home = process.env.HOME || process.env.USERPROFILE || process.cwd();
    return path.join(home, '.shanaxon');
  }

  static globalLedgerPath(): string {
    return path.join(MetricsCollector.globalLedgerDir(), 'global_ledger.json');
  }

  constructor(workspaceRoot: string) {
    this.ledgerPath = path.resolve(workspaceRoot, 'telemetry_ledger.json');
    this.globalLedgerPath = MetricsCollector.globalLedgerPath();
  }

  private enqueueWrite(targetPath: string, task: () => Promise<void>): Promise<void> {
    const prev = MetricsCollector.writeQueues.get(targetPath) || Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    MetricsCollector.writeQueues.set(targetPath, next);
    return next;
  }

  /**
   * Logs a single optimization pass telemetry metrics.
   * Serializes writes per ledger path and uses atomic temp-file renames to prevent concurrent clobbering.
   */
  async logMetrics(
    filePath: string,
    rawText: string,
    compressedText: string,
    tier: string,
    latencyMs: number,
    rotationLimit = 500
  ): Promise<void> {
    const rawTokens = Tokenizer.countTokens(rawText, filePath);
    const compressedTokens = Tokenizer.countTokens(compressedText, filePath);
    const savingsPct = rawTokens > 0 ? ((rawTokens - compressedTokens) / rawTokens) * 100 : 0;

    const record: TelemetryRecord = {
      timestamp: new Date().toISOString(),
      filePath,
      rawTokens,
      compressedTokens,
      tier: tier as any,
      savingsPct: parseFloat(savingsPct.toFixed(2)),
      latencyMs
    };

    const targetLedgerPath = this.ledgerPath;
    await this.enqueueWrite(targetLedgerPath, async () => {
      await this._appendRecord(targetLedgerPath, record, rotationLimit);
    });

    // Dual-write to global ledger (best-effort, never blocks the workspace write).
    const globalPath = this.globalLedgerPath;
    this.enqueueWrite(globalPath, async () => {
      await this._appendRecord(globalPath, record, rotationLimit * 10); // larger rotation for global
    }).catch(() => {});
  }

  private async _appendRecord(
    targetPath: string,
    record: TelemetryRecord,
    rotationLimit: number,
  ): Promise<void> {
    try {
      let records: TelemetryRecord[] = [];
      try {
        const data = await fs.readFile(targetPath, 'utf-8');
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) records = parsed;
      } catch {
        // File doesn't exist yet or is empty
      }

      records.push(record);

      if (records.length > rotationLimit) {
        const cutoff = Math.floor(rotationLimit / 2);
        const archiveRecords = records.slice(0, cutoff);
        const activeRecords = records.slice(cutoff);
        const timestamp = new Date().toISOString().replace(/[:.-]/g, '_');
        const archivePath = path.resolve(
          path.dirname(targetPath),
          `telemetry_ledger_archive_${timestamp}.json`,
        );
        await fs.writeFile(archivePath, JSON.stringify(archiveRecords, null, 2), 'utf-8');
        records = activeRecords;
      }

      const dir = path.dirname(targetPath);
      await fs.mkdir(dir, { recursive: true });
      const tempPath = `${targetPath}.${Date.now()}.${Math.random().toString(36).substring(2, 7)}.tmp`;
      try {
        await fs.writeFile(tempPath, JSON.stringify(records, null, 2), 'utf-8');
        await fs.rename(tempPath, targetPath);
      } catch (writeErr) {
        await fs.unlink(tempPath).catch(() => {});
        throw writeErr;
      }
    } catch (err) {
      console.error('Failed to log telemetry metrics:', err);
    }
  }

  /**
   * Formats a quick inline efficiency summary string.
   */
  formatInlineSummary(rawText: string, compressedText: string, tier: string, latencyMs: number, filePath?: string): string {
    const raw = Tokenizer.countTokens(rawText, filePath);
    const comp = Tokenizer.countTokens(compressedText, filePath);
    const saved = Math.max(0, raw - comp);
    const pct = raw > 0 ? ((saved / raw) * 100).toFixed(1) : '0';
    return `\n─── Tokenist ─ Saved ${saved.toLocaleString()} tokens (${pct}%) in ${latencyMs}ms [${tier} tier] ───\n`;
  }

  /**
   * Fetches all recorded telemetry records from telemetry_ledger.json.
   */
  async getRecords(): Promise<TelemetryRecord[]> {
    try {
      const data = await fs.readFile(this.ledgerPath, 'utf-8');
      return JSON.parse(data);
    } catch {
      return [];
    }
  }

  /**
   * Computes a simple, honest SessionSummary from the telemetry ledger.
   * Token counts come from stored records (BPE-counted at log time).
   * Cost estimate is included only when pricingModel is configured and
   * the registry entry is not stale.
   */
  async getSessionSummary(): Promise<SessionSummary> {
    const records = await this.getRecords();
    const config = getConfig();
    const pricingModelName = config.pricingModel || config.activeModel || null;

    const totalBaselineTokens = records.reduce((s, r) => s + r.rawTokens, 0);
    const totalOptimizedTokens = records.reduce((s, r) => s + r.compressedTokens, 0);
    const tokensSaved = Math.max(0, totalBaselineTokens - totalOptimizedTokens);
    const savingsPct =
      totalBaselineTokens > 0 ? (tokensSaved / totalBaselineTokens) * 100 : 0;
    const sessionStartedAt =
      records.length > 0 ? records[0].timestamp : null;

    let estimatedCostSavedUsd: number | null = null;
    let pricingStale = false;
    let stalenessWarning: string | null = null;

    if (pricingModelName) {
      const registry = ModelPricingRegistry.getInstance();
      const pricing = registry.getPricing(undefined, pricingModelName);
      if (pricing && pricing.pricingKnown) {
        pricingStale = registry.isPricingStale(pricing);
        stalenessWarning = registry.getStalenessWarning(pricing);
        // Omit cost figure when stale — show warning instead.
        if (!pricingStale) {
          const ratePerToken = pricing.inputCostPerMillion / 1_000_000;
          estimatedCostSavedUsd = parseFloat((tokensSaved * ratePerToken).toFixed(6));
        }
      }
    }

    return {
      filesProcessed: records.length,
      totalBaselineTokens,
      totalOptimizedTokens,
      tokensSaved,
      savingsPct: parseFloat(savingsPct.toFixed(2)),
      sessionStartedAt,
      estimatedCostSavedUsd,
      pricingModel: pricingModelName,
      pricingStale,
      stalenessWarning,
    };
  }
}
