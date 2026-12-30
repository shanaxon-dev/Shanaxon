import { TelemetryRecord } from '../types';
import { getConfig } from '../core/configLoader';
import { ModelPricingRegistry } from '../intelligence/economicsEngine';

export interface DashboardOptions {
  /** Restrict totals and rows to the most recent N operations. */
  last?: number;
  /** How many recent operations to list individually (default: 10). */
  recentLimit?: number;
}

function formatOperationTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return timestamp ? timestamp.slice(0, 19).replace('T', ' ') : 'unknown';
  }
  return date.toISOString().slice(11, 19);
}

function shortenOperationPath(filePath: string): string {
  if (!filePath) return '(unknown)';
  const normalized = filePath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  return segments.length <= 2 ? normalized : `.../${segments.slice(-2).join('/')}`;
}

/**
 * Formats and renders a premium ASCII telemetry metrics report with dollar cost estimations.
 */
export function renderDashboard(records: TelemetryRecord[], options: DashboardOptions = {}): string {
  const last = options.last !== undefined && options.last > 0 ? Math.floor(options.last) : undefined;
  const scopedRecords = last !== undefined ? records.slice(-last) : records;
  const windowLabel = last !== undefined ? ` (last ${last} operation${last === 1 ? '' : 's'})` : '';

  if (scopedRecords.length === 0) {
    return `
===========================================================
SHANAXON OPTIMIZATION LEDGER - NO RECORDS FOUND${windowLabel}
===========================================================
No optimization records found yet. Run scans or queries first.
===========================================================
`;
  }

  const totalCommands = scopedRecords.length;
  const rawCumulative = scopedRecords.reduce((sum, r) => sum + r.rawTokens, 0);
  const minimizedCumulative = scopedRecords.reduce((sum, r) => sum + r.compressedTokens, 0);
  const savedCumulative = rawCumulative - minimizedCumulative;
  const avgLatency = scopedRecords.reduce((sum, r) => sum + r.latencyMs, 0) / totalCommands;
  
  const overallSavingsPct = rawCumulative > 0 ? (savedCumulative / rawCumulative) * 100 : 0;

  const config = getConfig();
  const pricingModel = config.pricingModel || config.activeModel || 'claude-sonnet-4';
  const registry = ModelPricingRegistry.getInstance();
  const { pricing, isFallback } = registry.getPricingWithFallback(undefined, pricingModel, 'claude-sonnet-4');
  const ratePerToken = pricing.inputCostPerMillion / 1_000_000;
  const pricingDisplayName = registry.formatDisplayLabel(pricing, isFallback);
  const pricingStaleWarning = registry.getStalenessWarning(pricing);

  const rawCost = rawCumulative * ratePerToken;
  const compressedCost = minimizedCumulative * ratePerToken;
  const usdSaved = savedCumulative * ratePerToken;
  
  // Project monthly savings based on an average active developer usage of 1000 calls per month
  const projectedMonthlySavings = (savedCumulative / totalCommands) * 1000 * ratePerToken;

  // Render a 20-character wide ASCII progress bar representing efficiency %
  const barWidth = 20;
  const filledChars = Math.round((overallSavingsPct / 100) * barWidth);
  const emptyChars = Math.max(0, barWidth - filledChars);
  const asciiBar = '█'.repeat(filledChars) + '░'.repeat(emptyChars);

  const recentLimit = options.recentLimit !== undefined && options.recentLimit > 0 ? Math.floor(options.recentLimit) : 10;
  const recentOperations = scopedRecords.slice(-recentLimit).reverse();
  const recentLines = recentOperations.map((record) => {
    const saved = record.rawTokens - record.compressedTokens;
    return `  ${formatOperationTime(record.timestamp)}  ${shortenOperationPath(record.filePath)} | ${record.tier} | ${record.rawTokens.toLocaleString()}→${record.compressedTokens.toLocaleString()} tokens | ${record.savingsPct.toFixed(1)}% saved | ${saved.toLocaleString()} saved | ${record.latencyMs}ms`;
  });
  const zeroSavingsNote =
    overallSavingsPct <= 0
      ? '\nNote                       : No meaningful savings in this window. Dense files or lossless normal-tier reads often return unchanged content; that is expected, not a failure.'
      : '';

  return `
===========================================================
SHANAXON OPTIMIZATION LEDGER${windowLabel}
===========================================================
Total Intercepted Commands : ${totalCommands}
Raw Cumulative Input Tokens: ${rawCumulative.toLocaleString()} (${(rawCumulative / 1000).toFixed(1)}K)
Minimized Output Tokens    : ${minimizedCumulative.toLocaleString()} (${(minimizedCumulative / 1000).toFixed(1)}K)
Context Reclaimed Volume   : ${savedCumulative.toLocaleString()} Tokens Saved
System Efficiency Rating   : [${asciiBar}] ${overallSavingsPct.toFixed(1)}%
Average Execution Latency  : ${Math.round(avgLatency)}ms
-----------------------------------------------------------
Raw Context Cost (Est.)    : $${rawCost.toFixed(4)}
Minimized Context Cost     : $${compressedCost.toFixed(4)}
Estimated Cash Saved       : $${usdSaved.toFixed(4)}
Projected Monthly Savings  : $${projectedMonthlySavings.toFixed(2)} (at 1,000 calls/mo)
Active Pricing Model       : ${pricingDisplayName}
${pricingStaleWarning ? `Pricing Staleness Warning  : ${pricingStaleWarning}\n` : ''}Note                       : Token counts are local heuristic estimates, not provider-billed usage or verified total conversation-token savings.${zeroSavingsNote}
-----------------------------------------------------------
Recent Operations (latest ${recentOperations.length} of ${totalCommands}):
${recentLines.join('\n')}
===========================================================
`;
}
