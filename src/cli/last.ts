/**
 * shanaxon last — shows which files Shanaxon compressed in the last agent session.
 *
 * Reads .shanaxon/last_session.json and renders a table showing:
 *   - file path, compression tier, reduction %, token counts
 *   - why baseline files weren't compressed
 *   - hint to run `shanaxon verify <file>` for details
 */

import * as path from 'path';
import { readLastSession, SessionLogEntry } from '../core/sessionLog';

export interface LastOptions {
  all?: boolean;         // show all files (default: top 10 by tokens saved)
  json?: boolean;        // machine-readable JSON output
  workspaceRoot?: string;
}

const DEFAULT_MAX_FILES = 10;

function sep(char = '─', width = 60): string {
  return char.repeat(width);
}

function pad(s: string, width: number): string {
  if (s.length >= width) return s.slice(0, width - 1) + '…';
  return s + ' '.repeat(width - s.length);
}

function formatTier(entry: SessionLogEntry): string {
  if (entry.tier === 'baseline') {
    const reason = entry.baselineReason;
    if (reason === 'too_small') return 'baseline (too small)';
    if (reason === 'economic_gate') return 'baseline (no savings)';
    if (reason === 'quality_fallback') return 'baseline (quality gate)';
    return 'baseline';
  }
  if (entry.tier === 'omitted') return 'omitted (over budget)';
  return entry.tier;
}

function formatReduction(entry: SessionLogEntry): string {
  if (entry.tier === 'baseline' || entry.tier === 'omitted') return '  —  ';
  return `${entry.reductionPct.toFixed(1)}%`;
}

export function renderLastReport(entries: SessionLogEntry[], options: LastOptions = {}): string {
  const lines: string[] = [];

  const totalTokensSaved = entries.reduce(
    (s, e) => s + Math.max(0, e.originalTokens - e.compressedTokens),
    0,
  );
  const compressed = entries.filter((e) => e.tier !== 'baseline' && e.tier !== 'omitted');
  const baseline = entries.filter((e) => e.tier === 'baseline');

  lines.push('');
  lines.push(`  Last session — ${entries.length} files processed`);
  lines.push(`  ${sep()}`);
  lines.push(
    `  ${pad('File', 36)}  ${pad('Tier', 25)}  Saved`,
  );
  lines.push(`  ${sep()}`);

  const displayEntries = options.all
    ? entries
    : [...entries].sort((a, b) =>
        Math.max(0, b.originalTokens - b.compressedTokens) -
        Math.max(0, a.originalTokens - a.compressedTokens),
      ).slice(0, DEFAULT_MAX_FILES);

  for (const e of displayEntries) {
    const displayPath = e.relativePath || path.basename(e.filePath);
    const reduction = formatReduction(e);
    const tier = formatTier(e);
    lines.push(`  ${pad(displayPath, 36)}  ${pad(tier, 25)}  ${reduction}`);
  }

  if (!options.all && entries.length > DEFAULT_MAX_FILES) {
    lines.push(`  … and ${entries.length - DEFAULT_MAX_FILES} more  (run shanaxon last --all to see all)`);
  }

  lines.push(`  ${sep()}`);
  lines.push(
    `  ${compressed.length} compressed · ${baseline.length} served as-is · ${totalTokensSaved.toLocaleString()} tokens saved`,
  );
  lines.push('');
  lines.push(`  Run ${'\x1b[1m'}shanaxon verify <file>${'\x1b[0m'} to inspect any file in detail.`);
  lines.push(`  Run ${'\x1b[1m'}shanaxon gain${'\x1b[0m'} for all-time savings.`);
  lines.push('');

  return lines.join('\n');
}

export async function runLast(argv: string[]): Promise<void> {
  const options: LastOptions = {
    workspaceRoot: process.cwd(),
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all' || a === '-a') options.all = true;
    else if (a === '--json') options.json = true;
    else if (a === '--root' && argv[i + 1]) options.workspaceRoot = argv[++i];
  }

  const session = await readLastSession(options.workspaceRoot!);

  if (!session) {
    if (options.json) {
      console.log(JSON.stringify({ error: 'No session recorded yet.' }));
    } else {
      console.log('');
      console.log('  No session recorded yet.');
      console.log('  Run your AI agent with Shanaxon active, then try shanaxon last again.');
      console.log('');
    }
    return;
  }

  if (options.json) {
    console.log(JSON.stringify(session, null, 2));
    return;
  }

  console.log(renderLastReport(session.entries, options));
}
