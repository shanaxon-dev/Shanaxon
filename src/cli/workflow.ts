/**
 * Standalone CLI workflows for developers who are not using an MCP-enabled
 * editor. These commands reuse the same local compression engine, guardrails,
 * import graph, retrieve cache, and telemetry ledger as the MCP server.
 *
 * Examples:
 *   shanaxon read src/billing/calculator.ts --tier normal
 *   shanaxon map src --budget 4000 --out context-map.txt
 *   shanaxon pack src/a.ts src/b.ts --tier medium
 *   shanaxon impact src/billing/calculator.ts --hops 2
 *   shanaxon restore 1a2b3c4d --out restored.ts
 *   shanaxon report --last 10
 */
import * as path from 'path';
import { promises as fsp } from 'fs';
import { performance } from 'perf_hooks';
import { CodeCompressionEngine } from '../core/parser';
import { AstCache } from '../core/cache';
import { RetrieveCache } from '../core/retrieveCache';
import { WorkspaceIndexer } from '../core/workspaceIndexer';
import { ImportGraph } from '../core/importGraph';
import { ImportanceScorer } from '../core/importanceScorer';
import { enforceBudget, estimateTokens } from '../core/budgetManager';
import { loadConfig } from '../core/configLoader';
import { isSensitiveFile, validatePath } from '../core/guardrails';
import { MetricsCollector } from '../telemetry/metricsCollector';
import { renderDashboard } from '../telemetry/terminalConsole';
import { ContextReceiptGenerator, FileReceiptEntry } from '../core/contextReceipt';
import { renderReceiptedResponse } from '../core/responseBudget';
import { getPackageVersion } from '../version';
import { CompressionTier, TaskProfile, TelemetryRecord, WorkspaceConfig } from '../types';

type Tier = 'normal' | 'medium' | 'aggressive';
type ParsedFlags = Map<string, string | boolean>;

const VALID_TIERS: Tier[] = ['normal', 'medium', 'aggressive'];
const BOOLEAN_FLAGS = new Set(['json', 'raw', 'no-footer', 'help']);
const COMMON_OPTIONS = `Common options:
  --root <dir>        Run against another repository without changing directory
  --tier <tier>       normal | medium | aggressive (default: workspace config)
  --budget <tokens>   Hard cap for emitted output (minimum 4)
  --out <file>        Write output inside the workspace ("-" for stdout)
  --json              Emit structured JSON
  --raw               Emit original uncompressed content
  --no-footer         Omit the context receipt footer
  --help, -h          Show command help`;

interface Runtime {
  workspaceRoot: string;
  config: WorkspaceConfig;
  engine: CodeCompressionEngine;
  cache: AstCache;
  retrieveCache: RetrieveCache;
  metrics: MetricsCollector;
  receiptGenerator: ContextReceiptGenerator;
}

interface FileInput {
  filePath: string;
  code: string;
}

interface CompressedEntry extends FileInput {
  content: string;
  tier: CompressionTier;
  rawTokens: number;
  compressedTokens: number;
  savingsPct: number;
  latencyMs: number;
}

function parseFlags(args: string[]): { positional: string[]; flags: ParsedFlags } {
  const positional: string[] = [];
  const flags: ParsedFlags = new Map();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h') {
      flags.set('help', true);
      continue;
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      if (equals !== -1) {
        flags.set(arg.slice(2, equals), arg.slice(equals + 1));
        continue;
      }
      const name = arg.slice(2);
      if (BOOLEAN_FLAGS.has(name)) {
        flags.set(name, true);
        continue;
      }
      const next = args[i + 1];
      if (next !== undefined && (!next.startsWith('-') || next === '-')) {
        flags.set(name, next);
        i++;
      } else {
        flags.set(name, true);
      }
      continue;
    }
    positional.push(arg);
  }

  return { positional, flags };
}

function flagString(flags: ParsedFlags, name: string): string | undefined {
  const value = flags.get(name);
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`--${name} requires a value.`);
  return value;
}

function flagNumber(flags: ParsedFlags, name: string, fallback?: number): number | undefined {
  const value = flagString(flags, name);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`--${name} must be a positive number.`);
  }
  return Math.floor(parsed);
}

function readRoot(flags: ParsedFlags): string {
  const root = flagString(flags, 'root');
  return root ? path.resolve(process.cwd(), root) : process.cwd();
}

function readTier(flags: ParsedFlags, config: WorkspaceConfig): Tier {
  const raw = flagString(flags, 'tier') || flagString(flags, 'compression-tier');
  if (raw === undefined) {
    return VALID_TIERS.includes(config.defaultTier as Tier) ? (config.defaultTier as Tier) : 'medium';
  }
  if (!VALID_TIERS.includes(raw as Tier)) {
    throw new Error(`--tier must be one of: ${VALID_TIERS.join(', ')}.`);
  }
  return raw as Tier;
}

function readBudget(flags: ParsedFlags): number | undefined {
  const value = flagNumber(flags, 'budget');
  if (value === undefined) return undefined;
  if (value < 4) throw new Error('--budget must be at least 4 tokens.');
  return value;
}

function readHops(flags: ParsedFlags): number {
  return flagNumber(flags, 'hops', 3) as number;
}

function readLast(flags: ParsedFlags): number | undefined {
  return flagNumber(flags, 'last');
}

function relativePath(workspaceRoot: string, filePath: string): string {
  return path.relative(workspaceRoot, filePath).replace(/\\/g, '/');
}

function isWithin(baseDir: string, targetPath: string): boolean {
  const rel = path.relative(baseDir, targetPath);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function ensureWorkspaceRoot(workspaceRoot: string): Promise<void> {
  let stat;
  try {
    stat = await fsp.stat(workspaceRoot);
  } catch {
    throw new Error(`Workspace root not found: ${workspaceRoot}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`Workspace root is not a directory: ${workspaceRoot}`);
  }
}

async function resolveFile(workspaceRoot: string, rawPath: string): Promise<string> {
  const absPath = path.resolve(workspaceRoot, rawPath);
  if (isSensitiveFile(absPath)) {
    throw new Error(`Access denied: sensitive file blocked by Shanaxon guardrails: ${absPath}`);
  }
  if (!(await validatePath(absPath, workspaceRoot))) {
    throw new Error(`Access denied or file not found inside the workspace: ${rawPath}`);
  }
  const stat = await fsp.stat(absPath);
  if (!stat.isFile()) {
    throw new Error(`Not a file: ${rawPath}`);
  }
  return absPath;
}

async function resolveDirectory(workspaceRoot: string, rawPath: string): Promise<string> {
  const absPath = path.resolve(workspaceRoot, rawPath);
  if (!(await validatePath(absPath, workspaceRoot))) {
    throw new Error(`Access denied or directory not found inside the workspace: ${rawPath}`);
  }
  const stat = await fsp.stat(absPath);
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${rawPath}`);
  }
  return absPath;
}

function resolveOutputPath(workspaceRoot: string, rawPath: string): string {
  const absPath = path.resolve(workspaceRoot, rawPath);
  if (!isWithin(workspaceRoot, absPath)) {
    throw new Error('--out must point inside the workspace.');
  }
  if (isSensitiveFile(absPath)) {
    throw new Error(`Access denied: sensitive output path blocked by Shanaxon guardrails: ${absPath}`);
  }
  return absPath;
}

async function createRuntime(workspaceRoot: string, config: WorkspaceConfig): Promise<Runtime> {
  const engine = new CodeCompressionEngine();
  await engine.init();

  const cachePath = path.isAbsolute(config.cachePath)
    ? config.cachePath
    : path.resolve(workspaceRoot, config.cachePath);
  const cache = new AstCache(config.maxCacheSizeMb * 20, cachePath);
  await cache.loadFromDisk();

  const retrieveCache = new RetrieveCache(
    30 * 60 * 1000,
    500,
    path.resolve(workspaceRoot, '.shanaxon', 'retrieve_cache.json')
  );
  await retrieveCache.loadFromDisk();

  return {
    workspaceRoot,
    config,
    engine,
    cache,
    retrieveCache,
    metrics: new MetricsCollector(workspaceRoot),
    receiptGenerator: new ContextReceiptGenerator(),
  };
}

function defaultTaskProfile(config: WorkspaceConfig): TaskProfile {
  const qualityFloor = config.economics?.qualityFloor ?? config.qualityGateMinRetention ?? 0.80;
  return {
    taskType: 'unknown',
    complexityScore: 0.5,
    confidence: 0.5,
    detectedKeywords: [],
    recommendedBudgetMultiplier: 1.0,
    minRetentionThreshold: qualityFloor,
    reasoning: 'Standalone CLI default task profile',
  };
}

function makeEntry(
  filePath: string,
  code: string,
  content: string,
  tier: CompressionTier,
  latencyMs: number
): CompressedEntry {
  const rawTokens = estimateTokens(code, filePath);
  const compressedTokens = estimateTokens(content, filePath);
  return {
    filePath,
    code,
    content,
    tier,
    rawTokens,
    compressedTokens,
    savingsPct: rawTokens > 0 ? ((rawTokens - compressedTokens) / rawTokens) * 100 : 0,
    latencyMs,
  };
}

function toReceiptEntry(entry: CompressedEntry): FileReceiptEntry {
  return {
    filePath: entry.filePath,
    tier: entry.tier,
    rawTokens: entry.rawTokens,
    compressedTokens: entry.compressedTokens,
    savingsPct: Number(entry.savingsPct.toFixed(2)),
    hasRetrieveMarker: entry.content.includes('[shanaxon:retrieve'),
  };
}

async function compressOne(
  runtime: Runtime,
  filePath: string,
  code: string,
  tier: Tier
): Promise<string> {
  const cached = await runtime.cache.get(filePath, tier, code);
  if (cached !== null) return cached;

  const normal = await runtime.engine.compress(code, filePath, 'normal');
  const medium = await runtime.engine.compress(code, filePath, 'medium');
  const aggressive = await runtime.engine.compress(code, filePath, 'aggressive');
  await runtime.cache.set(filePath, { normal, medium, aggressive }, code);
  return tier === 'normal' ? normal : tier === 'medium' ? medium : aggressive;
}

async function compressBatch(
  runtime: Runtime,
  files: FileInput[],
  tier: Tier,
  budget?: number,
  importanceScores?: Map<string, number>
): Promise<CompressedEntry[]> {
  if (budget === undefined) {
    const entries: CompressedEntry[] = [];
    for (const file of files) {
      const started = performance.now();
      let content = await compressOne(runtime, file.filePath, file.code, tier);
      if (tier !== 'normal') {
        content = runtime.retrieveCache.injectMarker(content, file.code, file.filePath, tier);
      }
      entries.push(makeEntry(file.filePath, file.code, content, tier, Math.round(performance.now() - started)));
    }
    return entries;
  }

  const started = performance.now();
  const initialTiers = new Map<string, CompressionTier>();
  for (const file of files) initialTiers.set(file.filePath, tier);

  const { results } = await enforceBudget(files, runtime.engine, budget, importanceScores, {
    activeModel: runtime.config.activeModel,
    enableQualityGate: runtime.config.enableQualityGate !== false,
    taskProfile: defaultTaskProfile(runtime.config),
    qualityGateMinRetention:
      runtime.config.economics?.qualityFloor ?? runtime.config.qualityGateMinRetention ?? 0.80,
    initialTiers,
  });

  const elapsed = Math.max(0, performance.now() - started);
  const averageLatency = Math.round(elapsed / Math.max(1, results.length));
  const byPath = new Map(files.map((file) => [file.filePath, file]));

  return results.map((result) => {
    const input = byPath.get(result.filePath);
    const code = input?.code ?? '';
    let content = result.content;
    if (result.tier !== 'normal' && result.tier !== 'omitted') {
      content = runtime.retrieveCache.injectMarker(content, code, result.filePath, result.tier);
    }
    return makeEntry(result.filePath, code, content, result.tier, averageLatency);
  });
}

function buildBundle(
  entries: CompressedEntry[],
  header: string,
  workspaceRoot: string,
  budget?: number
): { body: string; included: CompressedEntry[]; omitted: CompressedEntry[] } {
  let body = header;
  const included: CompressedEntry[] = [];
  const omitted: CompressedEntry[] = [];

  for (const entry of entries) {
    if (entry.tier === 'omitted') {
      omitted.push(entry);
      continue;
    }
    const rel = relativePath(workspaceRoot, entry.filePath);
    const block = `\nFile: ${rel} (tier: ${entry.tier})\n${entry.content}`;
    if (budget === undefined || estimateTokens(body + block) <= budget) {
      body += block;
      included.push(entry);
    } else {
      omitted.push(entry);
    }
  }

  if (omitted.length > 0) {
    const hint = `\n[${omitted.length} file(s) omitted to stay within token budget; raise --budget or narrow the paths]`;
    if (budget === undefined || estimateTokens(body + hint) <= budget) {
      body += hint;
    }
  }

  return { body, included, omitted };
}

async function renderBundleResponse(
  runtime: Runtime,
  entries: CompressedEntry[],
  header: string,
  budget: number | undefined,
  includeFooter: boolean,
  toolName: string
): Promise<{ text: string; included: CompressedEntry[]; omitted: CompressedEntry[] }> {
  const { body, included, omitted } = buildBundle(entries, header, runtime.workspaceRoot, budget);
  let receipt = runtime.receiptGenerator.generate(
    toolName,
    included.map(toReceiptEntry),
    omitted.map((entry) => entry.filePath),
    budget ?? null
  );

  let rendered = renderReceiptedResponse(
    body,
    receipt,
    runtime.receiptGenerator,
    budget,
    includeFooter
  );

  if (budget !== undefined && rendered.totalTokens > budget && includeFooter) {
    rendered = renderReceiptedResponse(
      body,
      receipt,
      runtime.receiptGenerator,
      budget,
      false
    );
  }

  if (budget !== undefined && rendered.totalTokens > budget) {
    const minimalBody = estimateTokens('[omitted]') <= budget ? '[omitted]' : '';
    receipt = runtime.receiptGenerator.generate(
      toolName,
      [],
      entries.map((entry) => entry.filePath),
      budget
    );
    rendered = renderReceiptedResponse(
      minimalBody,
      receipt,
      runtime.receiptGenerator,
      budget,
      false
    );
  }

  return { text: rendered.text, included, omitted };
}

async function renderReadResponse(
  runtime: Runtime,
  absPath: string,
  code: string,
  tier: Tier,
  budget: number | undefined,
  includeFooter: boolean
): Promise<{ text: string; entry: CompressedEntry; included: CompressedEntry[]; omitted: CompressedEntry[] }> {
  let entry: CompressedEntry;

  if (budget === undefined) {
    const started = performance.now();
    let content = await compressOne(runtime, absPath, code, tier);
    if (tier !== 'normal') {
      content = runtime.retrieveCache.injectMarker(content, code, absPath, tier);
    }
    entry = makeEntry(absPath, code, content, tier, Math.round(performance.now() - started));
  } else {
    const markerReserve =
      tier === 'normal' ? 0 : runtime.retrieveCache.markerOverheadTokens(absPath);
    const contentBudget = Math.max(1, budget - markerReserve - 64);
    const entries = await compressBatch(
      runtime,
      [{ filePath: absPath, code }],
      tier,
      contentBudget
    );
    entry = entries[0];
  }

  let included = entry.tier === 'omitted' ? [] : [entry];
  let omitted = entry.tier === 'omitted' ? [entry] : [];
  let receipt = runtime.receiptGenerator.generate(
    'read_optimized_file',
    included.map(toReceiptEntry),
    omitted.map((item) => item.filePath),
    budget ?? null
  );
  let rendered = renderReceiptedResponse(
    entry.content,
    receipt,
    runtime.receiptGenerator,
    budget,
    includeFooter
  );

  if (budget !== undefined && rendered.totalTokens > budget && includeFooter) {
    rendered = renderReceiptedResponse(
      entry.content,
      receipt,
      runtime.receiptGenerator,
      budget,
      false
    );
  }

  if (budget !== undefined && rendered.totalTokens > budget) {
    const rel = relativePath(runtime.workspaceRoot, absPath);
    const notice = `[File "${rel}" omitted to stay within token budget]`;
    const finalContent = estimateTokens(notice) <= budget
      ? notice
      : estimateTokens('[omitted]') <= budget
        ? '[omitted]'
        : '';
    entry = makeEntry(absPath, code, finalContent, 'omitted', entry.latencyMs);
    included = [];
    omitted = [entry];
    receipt = runtime.receiptGenerator.generate(
      'read_optimized_file',
      [],
      [absPath],
      budget
    );
    rendered = renderReceiptedResponse(
      finalContent,
      receipt,
      runtime.receiptGenerator,
      budget,
      false
    );
  }

  return { text: rendered.text, entry, included, omitted };
}

async function readFileInputs(files: string[]): Promise<FileInput[]> {
  const inputs: FileInput[] = [];
  for (const filePath of files) {
    try {
      const code = await fsp.readFile(filePath, 'utf-8');
      inputs.push({ filePath, code });
    } catch {
      // Skip unreadable files; the indexer already filtered sensitive paths.
    }
  }
  return inputs;
}

async function buildGraph(
  runtime: Runtime,
  workspaceFiles: string[],
  filesToParse: string[]
): Promise<ImportGraph> {
  const parser = runtime.engine.getParser();
  if (!parser) return new ImportGraph(parser as any);

  const graph = new ImportGraph(parser);
  graph.setWorkspaceFiles(workspaceFiles);
  for (const filePath of filesToParse) {
    try {
      const code = await fsp.readFile(filePath, 'utf-8');
      await graph.parseFileImports(filePath, code, runtime.engine.getLoadedLanguages());
    } catch {
      // Unreadable/unsupported files simply do not contribute edges.
    }
  }
  return graph;
}

async function logEntries(runtime: Runtime, entries: CompressedEntry[]): Promise<void> {
  for (const entry of entries) {
    if (entry.tier === 'omitted') continue;
    try {
      await runtime.metrics.logMetrics(
        entry.filePath,
        entry.code,
        entry.content,
        entry.tier,
        entry.latencyMs,
        runtime.config.telemetryRotationLimit
      );
    } catch {}
  }
}

async function flushRuntime(runtime: Runtime): Promise<void> {
  await runtime.cache.flushToDisk();
  await runtime.retrieveCache.flushToDisk();
}

async function emitResult(text: string, flags: ParsedFlags, workspaceRoot: string): Promise<void> {
  const out = flagString(flags, 'out');
  if (out !== undefined && out !== '-') {
    const absPath = resolveOutputPath(workspaceRoot, out);
    await fsp.mkdir(path.dirname(absPath), { recursive: true });
    await fsp.writeFile(absPath, text, 'utf-8');
    console.log(
      `Wrote ${relativePath(workspaceRoot, absPath)} (${estimateTokens(text).toLocaleString()} estimated tokens)`
    );
    return;
  }
  console.log(text);
}

function serializeEntry(workspaceRoot: string, entry: CompressedEntry): Record<string, unknown> {
  return {
    file: relativePath(workspaceRoot, entry.filePath),
    tier: entry.tier,
    rawTokens: entry.rawTokens,
    compressedTokens: entry.compressedTokens,
    savingsPct: Number(entry.savingsPct.toFixed(2)),
    latencyMs: entry.latencyMs,
    content: entry.content,
  };
}

function hopsToObject(workspaceRoot: string, hops: Map<number, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [hop, files] of hops.entries()) {
    out[String(hop)] = files.map((file) => relativePath(workspaceRoot, file));
  }
  return out;
}

async function runRead(args: string[]): Promise<void> {
  const { positional, flags } = parseFlags(args);
  if (flags.has('help')) {
    printWorkflowHelp('read');
    return;
  }
  const fileArg = positional[0];
  if (!fileArg) throw new Error('Usage: shanaxon read <file> [options]');

  const workspaceRoot = readRoot(flags);
  await ensureWorkspaceRoot(workspaceRoot);
  const config = await loadConfig(workspaceRoot);
  const tier = readTier(flags, config);
  const budget = readBudget(flags);
  const json = flags.has('json');
  const raw = flags.has('raw');
  const includeFooter = !json && !flags.has('out') && !flags.has('no-footer') && !raw;

  const absPath = await resolveFile(workspaceRoot, fileArg);
  const code = await fsp.readFile(absPath, 'utf-8');
  const runtime = await createRuntime(workspaceRoot, config);

  let text: string;
  let entry: CompressedEntry;

  if (raw) {
    const rawTokens = estimateTokens(code, absPath);
    let content = code;
    if (budget !== undefined && rawTokens > budget) {
      const notice = `[File "${relativePath(workspaceRoot, absPath)}" omitted: raw content exceeds --budget ${budget}; raise --budget or remove --raw]`;
      content = estimateTokens(notice) <= budget
        ? notice
        : estimateTokens('[omitted]') <= budget
          ? '[omitted]'
          : '';
    }
    entry = makeEntry(absPath, code, content, 'normal', 0);
    text = content;
  } else {
    const rendered = await renderReadResponse(runtime, absPath, code, tier, budget, includeFooter);
    text = rendered.text;
    entry = rendered.entry;
  }

  await logEntries(runtime, entry.tier === 'omitted' ? [] : [entry]);
  await flushRuntime(runtime);

  if (json) {
    const payload = {
      command: 'read',
      tier: entry.tier,
      budget: budget ?? null,
      ...serializeEntry(workspaceRoot, entry),
    };
    await emitResult(JSON.stringify(payload, null, 2), flags, workspaceRoot);
    return;
  }

  await emitResult(text, flags, workspaceRoot);
}

async function runMap(args: string[]): Promise<void> {
  const { positional, flags } = parseFlags(args);
  if (flags.has('help')) {
    printWorkflowHelp('map');
    return;
  }
  const dirArg = positional[0] || '.';

  const workspaceRoot = readRoot(flags);
  await ensureWorkspaceRoot(workspaceRoot);
  const config = await loadConfig(workspaceRoot);
  const tier = readTier(flags, config);
  const budget = readBudget(flags);
  const json = flags.has('json');
  const raw = flags.has('raw');
  const includeFooter = !json && !flags.has('out') && !flags.has('no-footer') && !raw;

  const targetDir = await resolveDirectory(workspaceRoot, dirArg);
  const runtime = await createRuntime(workspaceRoot, config);
  const indexer = new WorkspaceIndexer(workspaceRoot);
  const allFiles = await indexer.indexWorkspace('.');
  const matchedFiles = allFiles.filter((file) => isWithin(targetDir, file));

  if (matchedFiles.length === 0) {
    throw new Error(`No supported source files found under: ${relativePath(workspaceRoot, targetDir) || '.'}`);
  }

  const fileInputs = await readFileInputs(matchedFiles);
  const graph = await buildGraph(runtime, allFiles, matchedFiles);
  const importanceMap = new ImportanceScorer().calculatePageRank(graph);
  const importanceScores = new Map<string, number>();
  for (const input of fileInputs) {
    const score = importanceMap.get(path.resolve(input.filePath))?.score;
    if (score !== undefined) importanceScores.set(input.filePath, score);
  }

  const contentBudget = budget !== undefined ? Math.max(1, budget - 160) : undefined;
  const entries = raw
    ? fileInputs.map((input) => makeEntry(input.filePath, input.code, input.code, 'normal', 0))
    : await compressBatch(runtime, fileInputs, tier, contentBudget, importanceScores);

  const header =
    `Shanaxon Map: ${relativePath(workspaceRoot, targetDir) || '.'} (tier: ${tier}` +
    `${budget !== undefined ? `, budget: ${budget}` : ''})\n` +
    `${'='.repeat(50)}\n`;

  const rendered = await renderBundleResponse(
    runtime,
    entries,
    header,
    budget,
    includeFooter,
    'fetch_optimized_repository_map'
  );

  await logEntries(runtime, entries);
  await flushRuntime(runtime);

  if (json) {
    const payload = {
      command: 'map',
      directory: relativePath(workspaceRoot, targetDir) || '.',
      tier,
      budget: budget ?? null,
      files: rendered.included.map((entry) => serializeEntry(workspaceRoot, entry)),
      omitted: rendered.omitted.map((entry) => relativePath(workspaceRoot, entry.filePath)),
    };
    await emitResult(JSON.stringify(payload, null, 2), flags, workspaceRoot);
    return;
  }

  await emitResult(rendered.text, flags, workspaceRoot);
}

async function resolvePackInputs(workspaceRoot: string, rawPaths: string[], allFiles: string[]): Promise<string[]> {
  const selected: string[] = [];
  for (const rawPath of rawPaths) {
    const absPath = path.resolve(workspaceRoot, rawPath);
    if (isSensitiveFile(absPath)) {
      throw new Error(`Access denied: sensitive path blocked by Shanaxon guardrails: ${absPath}`);
    }
    if (!(await validatePath(absPath, workspaceRoot))) {
      throw new Error(`Access denied or path not found inside the workspace: ${rawPath}`);
    }
    const stat = await fsp.stat(absPath);
    if (stat.isDirectory()) {
      for (const file of allFiles) {
        if (isWithin(absPath, file)) selected.push(file);
      }
    } else if (stat.isFile()) {
      selected.push(absPath);
    }
  }
  return Array.from(new Set(selected));
}

async function runPack(args: string[]): Promise<void> {
  const { positional, flags } = parseFlags(args);
  if (flags.has('help')) {
    printWorkflowHelp('pack');
    return;
  }
  if (positional.length === 0) {
    throw new Error('Usage: shanaxon pack <paths...> [options]');
  }

  const workspaceRoot = readRoot(flags);
  await ensureWorkspaceRoot(workspaceRoot);
  const config = await loadConfig(workspaceRoot);
  const tier = readTier(flags, config);
  const budget = readBudget(flags);
  const json = flags.has('json');
  const raw = flags.has('raw');
  const includeFooter = !json && !flags.has('out') && !flags.has('no-footer') && !raw;

  const runtime = await createRuntime(workspaceRoot, config);
  const indexer = new WorkspaceIndexer(workspaceRoot);
  const allFiles = await indexer.indexWorkspace('.');
  const selectedFiles = await resolvePackInputs(workspaceRoot, positional, allFiles);

  if (selectedFiles.length === 0) {
    throw new Error('No supported source files matched the provided paths.');
  }

  const fileInputs = await readFileInputs(selectedFiles);
  const graph = await buildGraph(runtime, allFiles, selectedFiles);
  const importanceMap = new ImportanceScorer().calculatePageRank(graph);
  const importanceScores = new Map<string, number>();
  for (const input of fileInputs) {
    const score = importanceMap.get(path.resolve(input.filePath))?.score;
    if (score !== undefined) importanceScores.set(input.filePath, score);
  }

  const contentBudget = budget !== undefined ? Math.max(1, budget - 160) : undefined;
  const entries = raw
    ? fileInputs.map((input) => makeEntry(input.filePath, input.code, input.code, 'normal', 0))
    : await compressBatch(runtime, fileInputs, tier, contentBudget, importanceScores);

  const header =
    `Shanaxon Pack: ${fileInputs.length} file(s) (tier: ${tier}` +
    `${budget !== undefined ? `, budget: ${budget}` : ''})\n` +
    `${'='.repeat(50)}\n`;

  const rendered = await renderBundleResponse(
    runtime,
    entries,
    header,
    budget,
    includeFooter,
    'pack_files'
  );

  await logEntries(runtime, entries);
  await flushRuntime(runtime);

  if (json) {
    const payload = {
      command: 'pack',
      tier,
      budget: budget ?? null,
      files: rendered.included.map((entry) => serializeEntry(workspaceRoot, entry)),
      omitted: rendered.omitted.map((entry) => relativePath(workspaceRoot, entry.filePath)),
    };
    await emitResult(JSON.stringify(payload, null, 2), flags, workspaceRoot);
    return;
  }

  await emitResult(rendered.text, flags, workspaceRoot);
}

async function runImpact(args: string[]): Promise<void> {
  const { positional, flags } = parseFlags(args);
  if (flags.has('help')) {
    printWorkflowHelp('impact');
    return;
  }
  const fileArg = positional[0];
  if (!fileArg) throw new Error('Usage: shanaxon impact <file> [--hops N] [--json]');

  const workspaceRoot = readRoot(flags);
  await ensureWorkspaceRoot(workspaceRoot);
  const config = await loadConfig(workspaceRoot);
  const hops = readHops(flags);
  const json = flags.has('json');

  const absPath = await resolveFile(workspaceRoot, fileArg);
  const runtime = await createRuntime(workspaceRoot, config);
  const indexer = new WorkspaceIndexer(workspaceRoot);
  const allFiles = await indexer.indexWorkspace('.');
  const graph = await buildGraph(runtime, allFiles, allFiles);
  const report = graph.getBlastRadius(absPath, hops);

  if (json) {
    const payload = {
      command: 'impact',
      targetFile: relativePath(workspaceRoot, report.targetFile),
      riskLevel: report.riskLevel,
      totalAffectedFiles: report.totalAffectedFiles,
      forwardDeps: hopsToObject(workspaceRoot, report.forwardDeps),
      reverseDeps: hopsToObject(workspaceRoot, report.reverseDeps),
    };
    await emitResult(JSON.stringify(payload, null, 2), flags, workspaceRoot);
    return;
  }

  const lines: string[] = [];
  lines.push('==================================================');
  lines.push('SHANAXON MULTI-HOP BLAST RADIUS ANALYSIS');
  lines.push('==================================================');
  lines.push(`Target File          : ${relativePath(workspaceRoot, report.targetFile)}`);
  lines.push(`Blast Radius Risk    : ${report.riskLevel.toUpperCase()}`);
  lines.push(`Total Affected Files : ${report.totalAffectedFiles}`);
  lines.push('--------------------------------------------------');
  lines.push('FORWARD DEPENDENCIES (Files imported by target):');
  if (report.forwardDeps.size === 0) {
    lines.push('  (None)');
  } else {
    for (const [hop, files] of report.forwardDeps.entries()) {
      lines.push(`  Hop ${hop}:`);
      for (const file of files) lines.push(`    - ${relativePath(workspaceRoot, file)}`);
    }
  }
  lines.push('--------------------------------------------------');
  lines.push('REVERSE DEPENDENCIES (Files that import target):');
  if (report.reverseDeps.size === 0) {
    lines.push('  (None)');
  } else {
    for (const [hop, files] of report.reverseDeps.entries()) {
      lines.push(`  Hop ${hop}:`);
      for (const file of files) lines.push(`    - ${relativePath(workspaceRoot, file)}`);
    }
  }
  if (report.totalAffectedFiles === 0) {
    lines.push('--------------------------------------------------');
    lines.push(
      'Hint: no dependency edges were found. Python bare-module imports are resolved by unique workspace path suffix; other languages currently require relative imports.'
    );
  }
  lines.push('==================================================');

  await emitResult(lines.join('\n'), flags, workspaceRoot);
}

async function runRestore(args: string[]): Promise<void> {
  const { positional, flags } = parseFlags(args);
  if (flags.has('help')) {
    printWorkflowHelp('restore');
    return;
  }
  const hash = positional[0];
  if (!hash) throw new Error('Usage: shanaxon restore <hash> [--out <file>]');

  const workspaceRoot = readRoot(flags);
  await ensureWorkspaceRoot(workspaceRoot);
  const json = flags.has('json');

  const cache = new RetrieveCache(
    30 * 60 * 1000,
    500,
    path.resolve(workspaceRoot, '.shanaxon', 'retrieve_cache.json')
  );
  await cache.loadFromDisk();
  const entry = cache.retrieve(hash);
  if (!entry) {
    throw new Error(
      `No cached uncompressed content found for retrieve hash "${hash}". It may have expired (30 minute TTL).`
    );
  }

  if (json) {
    const payload = {
      command: 'restore',
      hash,
      file: relativePath(workspaceRoot, entry.filePath),
      tier: entry.tier,
      content: entry.original,
    };
    await emitResult(JSON.stringify(payload, null, 2), flags, workspaceRoot);
    return;
  }

  await emitResult(entry.original, flags, workspaceRoot);
}

async function runReport(args: string[]): Promise<void> {
  const { flags } = parseFlags(args);
  if (flags.has('help')) {
    printWorkflowHelp('report');
    return;
  }

  const workspaceRoot = readRoot(flags);
  await ensureWorkspaceRoot(workspaceRoot);
  await loadConfig(workspaceRoot);
  const last = readLast(flags);
  const json = flags.has('json');

  let records: TelemetryRecord[] = [];
  try {
    const raw = await fsp.readFile(path.resolve(workspaceRoot, 'telemetry_ledger.json'), 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) records = parsed;
  } catch {}

  const scoped = last !== undefined ? records.slice(-last) : records;

  if (json) {
    const rawTokens = scoped.reduce((sum, record) => sum + record.rawTokens, 0);
    const compressedTokens = scoped.reduce((sum, record) => sum + record.compressedTokens, 0);
    const savedTokens = rawTokens - compressedTokens;
    const payload = {
      command: 'report',
      window: last ?? null,
      summary: {
        totalCommands: scoped.length,
        rawTokens,
        compressedTokens,
        savedTokens,
        savingsPct: rawTokens > 0 ? Number(((savedTokens / rawTokens) * 100).toFixed(2)) : 0,
      },
      records: scoped,
    };
    await emitResult(JSON.stringify(payload, null, 2), flags, workspaceRoot);
    return;
  }

  await emitResult(renderDashboard(records, { last }), flags, workspaceRoot);
}

function printWorkflowHelp(command: string): void {
  const usage: Record<string, string> = {
    read: 'shanaxon read <file> [--tier normal|medium|aggressive] [--budget N] [--out file] [--raw] [--json]',
    map: 'shanaxon map [dir] [--tier normal|medium|aggressive] [--budget N] [--out file] [--raw] [--json]',
    pack: 'shanaxon pack <paths...> [--tier normal|medium|aggressive] [--budget N] [--out file] [--raw] [--json]',
    impact: 'shanaxon impact <file> [--hops N] [--json]',
    restore: 'shanaxon restore <hash> [--out file] [--json]',
    report: 'shanaxon report [--last N] [--json]',
  };
  const descriptions: Record<string, string> = {
    read: 'Read one file as compressed, agent-ready context.',
    map: 'Build a compressed directory map with dependency-aware tiers.',
    pack: 'Pack files or directories into one compressed context bundle.',
    impact: 'Show forward and reverse dependency blast radius for a file.',
    restore: 'Restore original source from a [shanaxon:retrieve hash=...] marker.',
    report: 'Show local telemetry savings with a recent-operations breakdown.',
  };

  console.log(`Shanaxon v${getPackageVersion()} — ${descriptions[command] || 'standalone context optimization'}

Usage:
  ${usage[command] || 'shanaxon <command> [options]'}

${COMMON_OPTIONS}`);
}

export async function runWorkflowCommand(command: string, args: string[]): Promise<void> {
  switch (command) {
    case 'read':
      return runRead(args);
    case 'map':
      return runMap(args);
    case 'pack':
      return runPack(args);
    case 'impact':
      return runImpact(args);
    case 'restore':
      return runRestore(args);
    case 'report':
      return runReport(args);
    default:
      throw new Error(`Unknown workflow command: ${command}`);
  }
}
