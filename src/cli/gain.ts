/**
 * shanaxon gain — Visible savings dashboard CLI command.
 *
 * Reads the global ledger (~/.shanaxon/global_ledger.json) by default, or
 * the workspace ledger (./telemetry_ledger.json) when --workspace is passed.
 * Displays total tokens saved, avg reduction, cost estimate, and per-day graph.
 */

import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { TelemetryRecord } from '../types';
import { ModelPricingRegistry } from '../intelligence/economicsEngine';
import { MetricsCollector } from '../telemetry/metricsCollector';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DailyBucket {
  date: string; // YYYY-MM-DD
  tokensSaved: number;
  filesCompressed: number;
}

export interface GainSummary {
  totalFilesCompressed: number;
  totalBaselineTokens: number;
  totalOptimizedTokens: number;
  tokensSaved: number;
  avgReductionPct: number;
  estimatedCostSavedUsd: number | null;
  pricingModel: string | null;
  pricingStale: boolean;
  stalenessWarning: string | null;
  todayTokensSaved: number;
  todayFilesCompressed: number;
  weekTokensSaved: number;
  weekFilesCompressed: number;
  topFiles: Array<{ filePath: string; reductionPct: number; tier: string; tokensSaved: number }>;
  dailyBuckets: DailyBucket[];
  recordCount: number;
  ledgerPath: string;
}

export interface GainOptions {
  workspace?: boolean;    // use workspace ledger instead of global
  model?: string;         // override pricing model
  today?: boolean;        // filter to today only
  week?: boolean;         // filter to last 7 days
  graph?: boolean;        // show ASCII bar chart
  json?: boolean;         // machine-readable JSON output
  workspaceRoot?: string; // path to workspace root (default: cwd)
}

// ─── Core computation ─────────────────────────────────────────────────────────

function bucketDate(isoTimestamp: string): string {
  return isoTimestamp.slice(0, 10); // YYYY-MM-DD
}

function todayString(): string {
  return new Date().toISOString().slice(0, 10);
}

function sevenDaysAgo(): string {
  const d = new Date();
  d.setDate(d.getDate() - 6); // today + 6 previous days = 7 days
  return d.toISOString().slice(0, 10);
}

export function computeGainSummary(
  records: TelemetryRecord[],
  ledgerPath: string,
  options: GainOptions = {},
): GainSummary {
  // Filter by time window if requested.
  let filtered = records;
  const today = todayString();
  const weekStart = sevenDaysAgo();

  if (options.today) {
    filtered = records.filter((r) => bucketDate(r.timestamp) === today);
  } else if (options.week) {
    filtered = records.filter((r) => bucketDate(r.timestamp) >= weekStart);
  }

  const totalBaselineTokens = filtered.reduce((s, r) => s + r.rawTokens, 0);
  const totalOptimizedTokens = filtered.reduce((s, r) => s + r.compressedTokens, 0);
  const tokensSaved = Math.max(0, totalBaselineTokens - totalOptimizedTokens);
  const avgReductionPct =
    totalBaselineTokens > 0 ? (tokensSaved / totalBaselineTokens) * 100 : 0;

  // Today / week breakdowns (always computed from full records for sidebar stats).
  const todayRecords = records.filter((r) => bucketDate(r.timestamp) === today);
  const weekRecords = records.filter((r) => bucketDate(r.timestamp) >= weekStart);
  const todayTokensSaved = Math.max(
    0,
    todayRecords.reduce((s, r) => s + r.rawTokens - r.compressedTokens, 0),
  );
  const weekTokensSaved = Math.max(
    0,
    weekRecords.reduce((s, r) => s + r.rawTokens - r.compressedTokens, 0),
  );

  // Top files by reduction % (from filtered set, deduplicated by filePath — keep best).
  const fileMap = new Map<string, { reductionPct: number; tier: string; tokensSaved: number }>();
  for (const r of filtered) {
    const saved = r.rawTokens - r.compressedTokens;
    if (saved <= 0) continue;
    const existing = fileMap.get(r.filePath);
    if (!existing || r.savingsPct > existing.reductionPct) {
      fileMap.set(r.filePath, {
        reductionPct: r.savingsPct,
        tier: r.tier,
        tokensSaved: saved,
      });
    }
  }
  const topFiles = Array.from(fileMap.entries())
    .map(([filePath, v]) => ({ filePath, ...v }))
    .sort((a, b) => b.tokensSaved - a.tokensSaved)
    .slice(0, 5);

  // Daily buckets for graph (last 30 days).
  const bucketMap = new Map<string, DailyBucket>();
  const thirtyDaysAgo = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().slice(0, 10);
  })();
  for (const r of records) {
    const date = bucketDate(r.timestamp);
    if (date < thirtyDaysAgo) continue;
    const saved = Math.max(0, r.rawTokens - r.compressedTokens);
    const existing = bucketMap.get(date);
    if (existing) {
      existing.tokensSaved += saved;
      if (saved > 0) existing.filesCompressed++;
    } else {
      bucketMap.set(date, {
        date,
        tokensSaved: saved,
        filesCompressed: saved > 0 ? 1 : 0,
      });
    }
  }
  const dailyBuckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  // Cost estimate.
  const pricingModelName = options.model || null;
  let estimatedCostSavedUsd: number | null = null;
  let pricingStale = false;
  let stalenessWarning: string | null = null;

  if (pricingModelName) {
    const registry = ModelPricingRegistry.getInstance();
    const pricing = registry.getPricing(undefined, pricingModelName);
    if (pricing && pricing.pricingKnown) {
      pricingStale = registry.isPricingStale(pricing);
      stalenessWarning = registry.getStalenessWarning(pricing);
      if (!pricingStale) {
        const ratePerToken = pricing.inputCostPerMillion / 1_000_000;
        estimatedCostSavedUsd = parseFloat((tokensSaved * ratePerToken).toFixed(4));
      }
    }
  }

  return {
    totalFilesCompressed: filtered.filter((r) => r.rawTokens > r.compressedTokens).length,
    totalBaselineTokens,
    totalOptimizedTokens,
    tokensSaved,
    avgReductionPct: parseFloat(avgReductionPct.toFixed(1)),
    estimatedCostSavedUsd,
    pricingModel: pricingModelName,
    pricingStale,
    stalenessWarning,
    todayTokensSaved,
    todayFilesCompressed: todayRecords.filter((r) => r.rawTokens > r.compressedTokens).length,
    weekTokensSaved,
    weekFilesCompressed: weekRecords.filter((r) => r.rawTokens > r.compressedTokens).length,
    topFiles,
    dailyBuckets,
    recordCount: filtered.length,
    ledgerPath,
  };
}

// ─── Rendering ────────────────────────────────────────────────────────────────

function sep(char = '─', width = 51): string {
  return char.repeat(width);
}

function pad(s: string, width: number): string {
  return s.length >= width ? s.slice(0, width) : s + ' '.repeat(width - s.length);
}

export function renderGainGraph(dailyBuckets: DailyBucket[]): string {
  if (dailyBuckets.length === 0) return '  (no data yet)\n';

  const termWidth = Math.min(process.stdout.columns || 72, 72);
  const labelWidth = 11; // "MM-DD  " label
  const barAreaWidth = termWidth - labelWidth - 10; // leave room for the value

  const maxSaved = Math.max(...dailyBuckets.map((b) => b.tokensSaved), 1);

  const lines: string[] = [];
  for (const bucket of dailyBuckets) {
    const barLen = Math.round((bucket.tokensSaved / maxSaved) * barAreaWidth);
    const bar = '█'.repeat(Math.max(0, barLen));
    const label = bucket.date.slice(5); // MM-DD
    const value =
      bucket.tokensSaved > 0 ? `${(bucket.tokensSaved / 1000).toFixed(1)}K` : '';
    lines.push(`  ${label}  ${pad(bar, barAreaWidth)}  ${value}`);
  }
  return lines.join('\n');
}

export function renderGainReport(summary: GainSummary, options: GainOptions = {}): string {
  const lines: string[] = [];

  const windowLabel = options.today ? ' (today)' : options.week ? ' (last 7 days)' : ' (all time)';
  lines.push('');
  lines.push(`  Shanaxon savings${windowLabel}`);
  lines.push(`  ${sep()}`);
  lines.push(`  Files compressed  : ${summary.totalFilesCompressed.toLocaleString()}`);
  lines.push(
    `  Tokens saved      : ${summary.tokensSaved.toLocaleString()}  (avg ${summary.avgReductionPct.toFixed(1)}% per file)`,
  );

  if (summary.estimatedCostSavedUsd !== null && summary.pricingModel) {
    const registry = ModelPricingRegistry.getInstance();
    const pricing = registry.getPricing(undefined, summary.pricingModel);
    const rate = pricing ? `$${pricing.inputCostPerMillion.toFixed(2)}/1M` : '';
    lines.push(
      `  Est. cost saved   : ~$${summary.estimatedCostSavedUsd.toFixed(4)}  (${summary.pricingModel} ${rate})`,
    );
  } else if (summary.pricingStale && summary.stalenessWarning) {
    lines.push(`  Est. cost saved   : — (pricing stale)`);
    lines.push(`  ⚠  ${summary.stalenessWarning}`);
  } else {
    lines.push(
      `  Est. cost saved   : — (run shanaxon gain --model claude-sonnet-4 to show estimate)`,
    );
  }

  lines.push(`  ${sep()}`);
  lines.push(
    `  Today             : ${summary.todayTokensSaved.toLocaleString()} tokens · ${summary.todayFilesCompressed} files`,
  );
  lines.push(
    `  This week         : ${summary.weekTokensSaved.toLocaleString()} tokens · ${summary.weekFilesCompressed} files`,
  );

  if (summary.topFiles.length > 0) {
    lines.push(`  ${sep()}`);
    lines.push(`  Top files (most tokens saved):`);
    for (const f of summary.topFiles) {
      const shortPath = f.filePath.replace(/\\/g, '/').split('/').slice(-3).join('/');
      lines.push(
        `    ${pad(shortPath, 36)}  ${f.reductionPct.toFixed(1)}%  ${f.tier} tier`,
      );
    }
  }

  if (options.graph && summary.dailyBuckets.length > 0) {
    lines.push(`  ${sep()}`);
    lines.push(`  Daily savings (last 30 days):`);
    lines.push(renderGainGraph(summary.dailyBuckets));
  }

  lines.push(`  ${sep()}`);
  lines.push(
    `  Token counts: BPE (cl100k_base) where available, heuristic fallback otherwise.`,
  );
  lines.push(
    `  Cost estimates use hardcoded pricing — not provider-billed usage.`,
  );
  lines.push(`  Ledger: ${summary.ledgerPath}`);
  lines.push('');

  return lines.join('\n');
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export async function runGain(argv: string[]): Promise<void> {
  const options: GainOptions = {
    workspaceRoot: process.cwd(),
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--workspace' || a === '-w') options.workspace = true;
    else if (a === '--today') options.today = true;
    else if (a === '--week') options.week = true;
    else if (a === '--graph' || a === '-g') options.graph = true;
    else if (a === '--json') options.json = true;
    else if ((a === '--model' || a === '-m') && argv[i + 1]) {
      options.model = argv[++i];
    } else if (a.startsWith('--model=')) {
      options.model = a.slice('--model='.length);
    } else if (a === '--root' && argv[i + 1]) {
      options.workspaceRoot = argv[++i];
    }
  }

  // Resolve ledger path.
  let ledgerPath: string;
  if (options.workspace) {
    ledgerPath = path.resolve(options.workspaceRoot!, 'telemetry_ledger.json');
  } else {
    ledgerPath = MetricsCollector.globalLedgerPath();
    // Fall back to workspace ledger if global doesn't exist yet.
    try {
      await fs.access(ledgerPath);
    } catch {
      const workspaceLedger = path.resolve(options.workspaceRoot!, 'telemetry_ledger.json');
      try {
        await fs.access(workspaceLedger);
        ledgerPath = workspaceLedger;
      } catch {
        // Neither exists — will show zero-state.
      }
    }
  }

  // Read records.
  let records: TelemetryRecord[] = [];
  try {
    const raw = await fs.readFile(ledgerPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) records = parsed;
  } catch {
    // No ledger yet — zero-state is fine.
  }

  if (records.length === 0 && !options.json) {
    console.log('');
    console.log('  Shanaxon savings');
    console.log(`  ${sep()}`);
    console.log('  No data yet. Run your AI agent with Shanaxon active,');
    console.log('  then come back and run shanaxon gain again.');
    console.log(`  ${sep()}`);
    console.log('');
    return;
  }

  const summary = computeGainSummary(records, ledgerPath, options);

  if (options.json) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  console.log(renderGainReport(summary, options));
}
