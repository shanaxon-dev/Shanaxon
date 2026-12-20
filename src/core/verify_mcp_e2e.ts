/**
 * End-to-end MCP stdio integration test for Shanaxon.
 *
 * Spawns the real compiled MCP server (`node dist/index.js`) over stdio in a
 * temporary workspace and exercises the user-facing tool flow:
 *   - tools/list completeness
 *   - read_optimized_file (compression, receipt, retrieve marker)
 *   - retrieve_original (exact byte-for-byte round trip)
 *   - maxTokenBudget enforcement with tier escalation + marker preservation
 *   - fetch_optimized_repository_map (markers, receipts, hard budget)
 *   - compress_output (SmartCrusher)
 *   - run_benchmark (full deterministic suite)
 *   - get_context_receipt / get_optimization_receipt
 *   - cross-session retrieve_original recovery from disk
 *
 * Run with: npm run verify:e2e (requires `npm run build` first).
 */
import * as fs from 'fs';
import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Tokenizer } from './tokenizer';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SERVER_ENTRY = path.resolve(REPO_ROOT, 'dist', 'index.js');

const SAMPLE_CALCULATOR = `// Order pricing helpers used by the billing service.
/**
 * Calculates order totals with discounts and tax.
 * IMPORTANT: DO NOT REMOVE validation of quantities, prices, or coupon codes.
 */
export interface LineItem {
  sku: string;
  quantity: number;
  unitPrice: number;
  discountRate?: number;
}

export interface PricedOrder {
  items: LineItem[];
  subtotal: number;
  tax: number;
  total: number;
  couponApplied?: string;
}

const TAX_RATE = 0.08;
const MAX_ITEMS = 500;

/**
 * Validates a line item before pricing it.
 */
export function validateLineItem(item: LineItem): boolean {
  if (item.quantity <= 0) {
    throw new Error(\`Invalid quantity for \${item.sku}\`);
  }
  if (item.unitPrice < 0) {
    throw new Error(\`Invalid price for \${item.sku}\`);
  }
  if (item.quantity > MAX_ITEMS) {
    console.warn(\`Large quantity for \${item.sku}: \${item.quantity}\`);
  }
  return true;
}

/**
 * Applies a coupon code to a subtotal.
 */
export function applyCoupon(subtotal: number, couponCode?: string): number {
  let adjusted = subtotal;
  if (couponCode) {
    const normalized = couponCode.trim().toUpperCase();
    if (normalized === 'SAVE10') {
      adjusted *= 0.9;
    } else if (normalized === 'SAVE20') {
      adjusted *= 0.8;
    } else if (normalized === 'FREESHIP') {
      adjusted = Math.max(0, adjusted - 15);
    }
  }
  return adjusted;
}

/**
 * Calculates the final total for a list of line items.
 */
export function calculateOrderTotal(items: LineItem[], couponCode?: string): number {
  let subtotal = 0;
  for (const item of items) {
    validateLineItem(item);
    const raw = item.quantity * item.unitPrice;
    const discounted = raw * (1 - (item.discountRate ?? 0));
    subtotal += discounted;
    console.log(\`line item \${item.sku}: \${discounted}\`);
  }
  const discountedSubtotal = applyCoupon(subtotal, couponCode);
  const tax = discountedSubtotal * TAX_RATE;
  const total = discountedSubtotal + tax;
  return Math.round(total * 100) / 100;
}

export function buildPricedOrder(items: LineItem[], couponCode?: string): PricedOrder {
  let subtotal = 0;
  for (const item of items) {
    validateLineItem(item);
    subtotal += item.quantity * item.unitPrice * (1 - (item.discountRate ?? 0));
  }
  const discountedSubtotal = applyCoupon(subtotal, couponCode);
  const tax = discountedSubtotal * TAX_RATE;
  const total = discountedSubtotal + tax;
  return {
    items,
    subtotal: Math.round(discountedSubtotal * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    total: Math.round(total * 100) / 100,
    couponApplied: couponCode,
  };
}
`;

const SAMPLE_HELPER = `import { LineItem, calculateOrderTotal, buildPricedOrder } from './calculator';

export function makeSampleItems(): LineItem[] {
  const items: LineItem[] = [];
  for (let index = 0; index < 5; index++) {
    items.push({
      sku: \`SKU-\${index}\`,
      quantity: index + 1,
      unitPrice: 12.5 + index,
      discountRate: index === 4 ? 0.1 : undefined,
    });
  }
  return items;
}

export function summarizeInvoice(items: LineItem[], couponCode?: string): string {
  const order = buildPricedOrder(items, couponCode);
  const total = calculateOrderTotal(items, couponCode);
  const lines: string[] = [];
  for (const item of order.items) {
    lines.push(\`\${item.sku} x\${item.quantity} @ \${item.unitPrice}\`);
  }
  lines.push(\`Subtotal: \${order.subtotal}\`);
  lines.push(\`Tax: \${order.tax}\`);
  lines.push(\`Total: \${order.total} (recalc: \${total})\`);
  return lines.join('\\n');
}

export function filterExpensiveItems(items: LineItem[], threshold: number): LineItem[] {
  const result: LineItem[] = [];
  for (const item of items) {
    if (item.unitPrice >= threshold) {
      result.push(item);
    } else {
      console.log(\`Skipping cheap item \${item.sku}\`);
    }
  }
  return result;
}
`;

interface CheckResult {
  name: string;
  passed: boolean;
  details: string;
}

const checks: CheckResult[] = [];

function check(name: string, passed: boolean, details = ''): void {
  checks.push({ name, passed, details });
  const mark = passed ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${details ? ` — ${details}` : ''}`);
}

interface ToolCallResult {
  text: string;
  isError: boolean;
  raw: any;
}

async function connectSession(workspaceRoot: string): Promise<{ client: Client; transport: StdioClientTransport; stderr: () => string }> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_ENTRY],
    cwd: workspaceRoot,
    stderr: 'pipe',
    env: {
      ...getSafeEnv(),
      SHANAXON_ECONOMICS_ENABLED: 'true',
    },
  });
  let stderrBuf = '';
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString();
  });
  const client = new Client(
    { name: 'shanaxon-e2e-client', version: '1.0.0' },
    { capabilities: {} }
  );
  await client.connect(transport);
  return { client, transport, stderr: () => stderrBuf };
}

function getSafeEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) {
    const val = process.env[key];
    if (val !== undefined) env[key] = val;
  }
  return env;
}

async function callTool(client: Client, name: string, args: Record<string, any> = {}): Promise<ToolCallResult> {
  const raw = await client.callTool({ name, arguments: args }, undefined, { timeout: 180_000 });
  const content = (raw as any).content as Array<{ type: string; text?: string }>;
  const text = content
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text as string)
    .join('\n');
  return { text, isError: (raw as any).isError === true, raw };
}

function parseReceiptFooter(text: string): {
  rawTokens: number;
  compressedTokens: number;
  savingsPct: number;
  included: number;
  omitted: number;
  markers: number;
  budgetUsed?: number;
  budgetLimit?: number;
} | null {
  const filesMatch = text.match(/Files:\s+(\d+)\s+included\s+\((\d+)\s+omitted\)\s+\|\s+Tokens:\s+([\d,]+)\s+→\s+([\d,]+)\s+\(([\d.]+)%\s+saved\)/);
  if (!filesMatch) return null;
  const markersMatch = text.match(/Reversible CCR Markers:\s+(\d+)\s+active/);
  const budgetMatch = text.match(/Budget Utilization:\s+(\d+)\/(\d+)\s+tokens/);
  return {
    included: Number(filesMatch[1]),
    omitted: Number(filesMatch[2]),
    rawTokens: Number(filesMatch[3].replace(/,/g, '')),
    compressedTokens: Number(filesMatch[4].replace(/,/g, '')),
    savingsPct: Number(filesMatch[5]),
    markers: markersMatch ? Number(markersMatch[1]) : 0,
    budgetUsed: budgetMatch ? Number(budgetMatch[1]) : undefined,
    budgetLimit: budgetMatch ? Number(budgetMatch[2]) : undefined,
  };
}

function extractMarkerHashes(text: string): string[] {
  return Array.from(text.matchAll(/\[shanaxon:retrieve hash=([a-f0-9]{8})\]/g)).map((m) => m[1]);
}

async function main(): Promise<void> {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(`Compiled MCP server not found at ${SERVER_ENTRY}. Run "npm run build" first.`);
  }

  const workspace = await fsp.mkdtemp(path.join(os.tmpdir(), 'shanaxon-e2e-'));
  const srcDir = path.join(workspace, 'src');
  await fsp.mkdir(srcDir, { recursive: true });
  await fsp.writeFile(path.join(srcDir, 'calculator.ts'), SAMPLE_CALCULATOR, 'utf-8');
  await fsp.writeFile(path.join(srcDir, 'helper.ts'), SAMPLE_HELPER, 'utf-8');
  await fsp.writeFile(path.join(workspace, '.shanaxon.json'), JSON.stringify({
    defaultTier: 'medium',
    activeModel: 'claude-3-7-sonnet',
    pricingModel: 'claude-3-7-sonnet',
    enableQualityGate: true,
    qualityGateMinRetention: 0.80,
    economics: {
      enabled: true,
      minimumSavingsPercent: 1.0,
      qualityFloor: 0.80
    }
  }, null, 2), 'utf-8');

  console.log(`Shanaxon MCP E2E workspace: ${workspace}`);
  let session1: { client: Client; transport: StdioClientTransport; stderr: () => string } | null = null;
  let session2: { client: Client; transport: StdioClientTransport; stderr: () => string } | null = null;

  try {
    session1 = await connectSession(workspace);
    const client = session1.client;

    // 1. tools/list completeness
    const toolList = await client.listTools();
    const toolNames = toolList.tools.map((t) => t.name);
    const requiredTools = [
      'read_optimized_file',
      'fetch_optimized_repository_map',
      'retrieve_original',
      'compress_output',
      'run_benchmark',
      'get_context_receipt',
      'get_optimization_receipt'
    ];
    const missingTools = requiredTools.filter((name) => !toolNames.includes(name));
    check(
      'MCP tools/list exposes the full tool surface',
      missingTools.length === 0 && toolNames.length === 22,
      `count=${toolNames.length}${missingTools.length ? `, missing=${missingTools.join(',')}` : ''}`
    );

    // 2. read_optimized_file (explicit medium) -> marker + receipt
    const readMedium = await callTool(client, 'read_optimized_file', {
      filePath: 'src/calculator.ts',
      compressionTier: 'medium'
    });
    check('read_optimized_file medium succeeds', !readMedium.isError, readMedium.isError ? readMedium.text.slice(0, 200) : '');
    const mediumHashes = extractMarkerHashes(readMedium.text);
    check(
      'read_optimized_file medium emits retrieve marker',
      mediumHashes.length === 1,
      `hashes=${mediumHashes.join(',')}`
    );
    const mediumReceipt = parseReceiptFooter(readMedium.text);
    check(
      'read_optimized_file receipt reports real token savings',
      !!mediumReceipt &&
        mediumReceipt.rawTokens > mediumReceipt.compressedTokens &&
        mediumReceipt.compressedTokens > 0 &&
        mediumReceipt.savingsPct > 1 &&
        mediumReceipt.markers === 1 &&
        Math.abs(mediumReceipt.savingsPct - ((mediumReceipt.rawTokens - mediumReceipt.compressedTokens) / mediumReceipt.rawTokens) * 100) < 0.05,
      mediumReceipt
        ? `tokens ${mediumReceipt.rawTokens}→${mediumReceipt.compressedTokens} (${mediumReceipt.savingsPct}%), markers=${mediumReceipt.markers}`
        : 'receipt footer not found'
    );
    check(
      'read_optimized_file preserves exported API signatures',
      readMedium.text.includes('export function calculateOrderTotal') &&
        readMedium.text.includes('export function buildPricedOrder') &&
        readMedium.text.includes('export interface LineItem'),
      ''
    );

    // 3. retrieve_original exact round trip (same session)
    const mediumHash = mediumHashes[0];
    if (mediumHash) {
      const restored = await callTool(client, 'retrieve_original', { hash: mediumHash });
      const headerSplit = restored.text.indexOf('\n\n');
      const restoredBody = headerSplit >= 0 ? restored.text.slice(headerSplit + 2) : restored.text;
      check(
        'retrieve_original returns byte-identical original content',
        !restored.isError && restoredBody === SAMPLE_CALCULATOR,
        `originalChars=${SAMPLE_CALCULATOR.length}, restoredChars=${restoredBody.length}`
      );
    } else {
      check('retrieve_original returns byte-identical original content', false, 'no marker hash available');
    }

    // Unknown hash should fail cleanly
    const missingRetrieve = await callTool(client, 'retrieve_original', { hash: 'deadbeef' });
    check(
      'retrieve_original rejects unknown hash cleanly',
      missingRetrieve.isError && /No cached uncompressed content/i.test(missingRetrieve.text),
      missingRetrieve.text.slice(0, 120)
    );

    // 4. get_optimization_receipt matches emitted content
    const optReceiptRes = await callTool(client, 'get_optimization_receipt');
    let optReceipt: any = null;
    try {
      optReceipt = JSON.parse(optReceiptRes.text);
    } catch {}
    check(
      'get_optimization_receipt reflects final compressed content',
      !!optReceipt &&
        !optReceiptRes.isError &&
        optReceipt.originalTokenEstimate === mediumReceipt?.rawTokens &&
        optReceipt.finalTokenEstimate === mediumReceipt?.compressedTokens &&
        optReceipt.savingsPct === mediumReceipt?.savingsPct &&
        optReceipt.finalTokenEstimate < optReceipt.originalTokenEstimate,
      optReceipt
        ? `orig=${optReceipt.originalTokenEstimate}, final=${optReceipt.finalTokenEstimate}, savings=${optReceipt.savingsPct}%`
        : optReceiptRes.text.slice(0, 160)
    );

    // 5. maxTokenBudget escalation from explicit normal -> medium, preserving marker and budget
    // Leave room for the full response footer so the normal-budget path keeps the receipt.
    const maxBudget = mediumReceipt ? mediumReceipt.compressedTokens + 220 : 600;
    const readBudget = await callTool(client, 'read_optimized_file', {
      filePath: 'src/calculator.ts',
      compressionTier: 'normal',
      maxTokenBudget: maxBudget
    });
    const budgetReceipt = parseReceiptFooter(readBudget.text);
    const budgetHashes = extractMarkerHashes(readBudget.text);
    const budgetResponseTokens = Tokenizer.countTokens(readBudget.text);
    check(
      'read_optimized_file maxTokenBudget escalates tier, keeps marker, and full response fits budget',
      !readBudget.isError &&
        !!budgetReceipt &&
        budgetReceipt.compressedTokens <= maxBudget &&
        budgetReceipt.budgetLimit === maxBudget &&
        budgetReceipt.budgetUsed === budgetResponseTokens &&
        budgetResponseTokens <= maxBudget &&
        budgetHashes.length === 1 &&
        budgetReceipt.rawTokens > budgetReceipt.compressedTokens,
      budgetReceipt
        ? `response=${budgetResponseTokens}/${maxBudget}, content=${budgetReceipt.compressedTokens}, budgetUsed=${budgetReceipt.budgetUsed}, markers=${budgetHashes.length}`
        : readBudget.text.slice(-240)
    );
    if (budgetHashes[0]) {
      const restoredBudget = await callTool(client, 'retrieve_original', { hash: budgetHashes[0] });
      check(
        'budget-escalated output round-trips through retrieve_original',
        !restoredBudget.isError && restoredBudget.text.endsWith(SAMPLE_CALCULATOR),
        ''
      );
    } else {
      check('budget-escalated output round-trips through retrieve_original', false, 'no marker hash in budget output');
    }

    // 5b. Very tight read budget: response must still respect total token cap
    const tinyReadBudget = 64;
    const tinyReadRes = await callTool(client, 'read_optimized_file', {
      filePath: 'src/calculator.ts',
      compressionTier: 'aggressive',
      maxTokenBudget: tinyReadBudget
    });
    const tinyReadTokens = Tokenizer.countTokens(tinyReadRes.text);
    check(
      'read_optimized_file enforces hard maxTokenBudget for very tight ceilings',
      !tinyReadRes.isError && tinyReadTokens <= tinyReadBudget,
      `response=${tinyReadTokens}/${tinyReadBudget}`
    );

    // 5c. Invalid budget is rejected instead of silently ignored
    const invalidBudgetRes = await callTool(client, 'read_optimized_file', {
      filePath: 'src/calculator.ts',
      maxTokenBudget: 0
    });
    check(
      'read_optimized_file rejects invalid maxTokenBudget',
      invalidBudgetRes.isError && /maxTokenBudget/i.test(invalidBudgetRes.text),
      invalidBudgetRes.text.slice(0, 120)
    );

    // 6. fetch_optimized_repository_map (no budget) -> markers + receipt
    const mapScenario = await callTool(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src',
      level: 'medium'
    });
    const mapReceipt = parseReceiptFooter(mapScenario.text);
    const mapHashes = extractMarkerHashes(mapScenario.text);
    check(
      'fetch_optimized_repository_map returns optimized files with markers and receipt',
      !mapScenario.isError &&
        mapScenario.text.includes('calculator.ts') &&
        mapScenario.text.includes('helper.ts') &&
        !!mapReceipt &&
        mapReceipt.included === 2 &&
        mapReceipt.rawTokens > mapReceipt.compressedTokens &&
        mapHashes.length >= 1 &&
        mapReceipt.markers === mapHashes.length,
      mapReceipt
        ? `files=${mapReceipt.included}, tokens=${mapReceipt.rawTokens}→${mapReceipt.compressedTokens}, markers=${mapHashes.length}`
        : 'receipt footer not found'
    );
    if (mapHashes[0]) {
      const restoredMap = await callTool(client, 'retrieve_original', { hash: mapHashes[0] });
      check(
        'repository map marker round-trips through retrieve_original',
        !restoredMap.isError &&
          (restoredMap.text.endsWith(SAMPLE_CALCULATOR) || restoredMap.text.endsWith(SAMPLE_HELPER)),
        ''
      );
    } else {
      check('repository map marker round-trips through retrieve_original', false, 'no map marker');
    }

    // 7. fetch_optimized_repository_map with hard maxTokenBudget
    const mapCompressed = mapReceipt?.compressedTokens ?? 0;
    const mapBudget = Math.max(80, Math.floor(mapCompressed * 0.75));
    const mapBudgetRes = await callTool(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src',
      level: 'medium',
      maxTokenBudget: mapBudget
    });
    const mapBudgetReceipt = parseReceiptFooter(mapBudgetRes.text);
    const mapBudgetResponseTokens = Tokenizer.countTokens(mapBudgetRes.text);
    check(
      'fetch_optimized_repository_map respects maxTokenBudget end-to-end',
      !mapBudgetRes.isError &&
        mapBudgetResponseTokens <= mapBudget &&
        mapBudgetRes.text.includes(`Max Token Budget: ${mapBudget}`) &&
        (!mapBudgetReceipt ||
          (mapBudgetReceipt.budgetLimit === mapBudget &&
            mapBudgetReceipt.budgetUsed === mapBudgetResponseTokens &&
            mapBudgetReceipt.compressedTokens <= mapBudget)),
      mapBudgetReceipt
        ? `response=${mapBudgetResponseTokens}/${mapBudget}, content=${mapBudgetReceipt.compressedTokens}, included=${mapBudgetReceipt.included}, omitted=${mapBudgetReceipt.omitted}`
        : `response=${mapBudgetResponseTokens}/${mapBudget}, receipt footer omitted for tight budget`
    );
    const countCompressedBlocks = (text: string): number =>
      (text.match(/\(Allocated Tier: (?:medium|aggressive)\)/g) || []).length;
    const mapBudgetMarkers = extractMarkerHashes(mapBudgetRes.text);
    check(
      'budget-trimmed repository map keeps markers aligned with compressed blocks',
      mapBudgetMarkers.length === countCompressedBlocks(mapBudgetRes.text) &&
        (mapBudgetReceipt
          ? mapBudgetReceipt.markers === mapBudgetMarkers.length
          : mapBudgetRes.text.includes(`Max Token Budget: ${mapBudget}`)),
      `markers=${mapBudgetMarkers.length}, compressedBlocks=${countCompressedBlocks(mapBudgetRes.text)}`
    );

    // Near the untrimmed budget a compressed file should survive trimming and
    // retain its retrieve marker.
    const markerBudget = mapCompressed + 40;
    const markerBudgetRes = await callTool(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src',
      level: 'medium',
      maxTokenBudget: markerBudget
    });
    const markerBudgetTokens = Tokenizer.countTokens(markerBudgetRes.text);
    const markerBudgetHashes = extractMarkerHashes(markerBudgetRes.text);
    check(
      'marker-preserving map trim keeps a compressed file and its retrieve marker',
      !markerBudgetRes.isError &&
        markerBudgetTokens <= markerBudget &&
        markerBudgetHashes.length >= 1 &&
        markerBudgetHashes.length === countCompressedBlocks(markerBudgetRes.text),
      `response=${markerBudgetTokens}/${markerBudget}, markers=${markerBudgetHashes.length}, compressedBlocks=${countCompressedBlocks(markerBudgetRes.text)}`
    );
    if (markerBudgetHashes[0]) {
      const restoredMarkerBudget = await callTool(client, 'retrieve_original', { hash: markerBudgetHashes[0] });
      check(
        'marker-preserving map trim round-trips through retrieve_original',
        !restoredMarkerBudget.isError &&
          (restoredMarkerBudget.text.endsWith(SAMPLE_CALCULATOR) ||
            restoredMarkerBudget.text.endsWith(SAMPLE_HELPER)),
        ''
      );
    } else {
      check('marker-preserving map trim round-trips through retrieve_original', false, 'no marker hash');
    }

    const tinyMapBudget = 40;
    const tinyMapRes = await callTool(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src',
      level: 'medium',
      maxTokenBudget: tinyMapBudget
    });
    const tinyMapTokens = Tokenizer.countTokens(tinyMapRes.text);
    check(
      'fetch_optimized_repository_map enforces hard maxTokenBudget for very tight ceilings',
      !tinyMapRes.isError && tinyMapTokens <= tinyMapBudget,
      `response=${tinyMapTokens}/${tinyMapBudget}`
    );

    // 8. compress_output (SmartCrusher)
    const jsonPayload = JSON.stringify({
      status: 'ok',
      requestId: 'req-123456',
      data: Array.from({ length: 120 }, (_, i) => ({
        id: i,
        name: `item-${i}`,
        description: `A repeated verbose description for item number ${i} in the payload`,
        tags: ['alpha', 'beta', 'gamma'],
        nested: { verboseField: 'value', noisyMetadata: `noise-${i}-noise-${i}` }
      })),
      errors: []
    }, null, 2);
    const crushRes = await callTool(client, 'compress_output', { content: jsonPayload });
    const crushMatch = crushRes.text.match(/\[SmartCrusher\] Detected:\s+(\w+)\s+\|\s+(\d+)\s+→\s+(\d+)\s+tokens\s+\(([\d.]+)%\s+saved\)/);
    check(
      'compress_output detects JSON, compresses it, and reports savings',
      !crushRes.isError &&
        !!crushMatch &&
        crushMatch[1].toUpperCase() === 'JSON' &&
        Number(crushMatch[2]) > Number(crushMatch[3]) &&
        Number(crushMatch[4]) > 0 &&
        Number(crushMatch[3]) < jsonPayload.length / 2,
      crushMatch ? `${crushMatch[2]}→${crushMatch[3]} tokens (${crushMatch[4]}%)` : crushRes.text.slice(0, 160)
    );

    // 9. run_benchmark
    const benchRes = await callTool(client, 'run_benchmark');
    let bench: any = null;
    try {
      bench = JSON.parse(benchRes.text);
    } catch {}
    check(
      'run_benchmark executes the full suite with all scenarios passing',
      !benchRes.isError &&
        !!bench &&
        bench.totalScenarios >= 50 &&
        bench.results?.length === bench.totalScenarios &&
        bench.passedScenarios === bench.totalScenarios &&
        bench.passRatePct === 100,
      bench ? `${bench.passedScenarios}/${bench.totalScenarios} passed (${bench.passRatePct}%)` : benchRes.text.slice(0, 160)
    );

    // 10. get_context_receipt session audit
    const sessionReceipt = await callTool(client, 'get_context_receipt');
    check(
      'get_context_receipt lists read_optimized_file and repository map operations',
      !sessionReceipt.isError &&
        sessionReceipt.text.includes('Total Requests Audited') &&
        sessionReceipt.text.includes('read_optimized_file') &&
        sessionReceipt.text.includes('fetch_optimized_repository_map'),
      sessionReceipt.text.match(/Total Requests Audited\s*:\s*(\d+)/)?.[0] ?? ''
    );

    // Save preview and hash for cross-session persistence test, then close session 1
    await session1.transport.close();
    session1 = null;

    // 11. Cross-session retrieve_original from disk cache
    const diskCachePath = path.join(workspace, '.shanaxon', 'retrieve_cache.json');
    const diskCacheExists = fs.existsSync(diskCachePath);
    let diskHasHash = false;
    if (diskCacheExists && mediumHash) {
      const diskData = JSON.parse(await fsp.readFile(diskCachePath, 'utf-8'));
      diskHasHash = Object.prototype.hasOwnProperty.call(diskData, mediumHash);
    }
    check(
      'retrieve cache is flushed to disk before session end',
      diskCacheExists && diskHasHash,
      `path=${diskCachePath}`
    );

    session2 = await connectSession(workspace);
    if (mediumHash) {
      const restoredCrossSession = await callTool(session2.client, 'retrieve_original', { hash: mediumHash });
      const bodyIndex = restoredCrossSession.text.indexOf('\n\n');
      const body = bodyIndex >= 0 ? restoredCrossSession.text.slice(bodyIndex + 2) : restoredCrossSession.text;
      check(
        'retrieve_original recovers exact original in a fresh MCP session',
        !restoredCrossSession.isError && body === SAMPLE_CALCULATOR,
        `restoredChars=${body.length}`
      );
    } else {
      check('retrieve_original recovers exact original in a fresh MCP session', false, 'no marker hash available');
    }
  } finally {
    if (session1) {
      try { await session1.transport.close(); } catch {}
    }
    if (session2) {
      try { await session2.transport.close(); } catch {}
    }
    if (process.env.SHANAXON_KEEP_E2E_WORKSPACE === '1') {
      console.log(`Kept E2E workspace for inspection: ${workspace}`);
    } else {
      try { await fsp.rm(workspace, { recursive: true, force: true }); } catch {}
    }
  }

  const failed = checks.filter((c) => !c.passed);
  console.log(`\n${checks.length - failed.length}/${checks.length} E2E checks passed.`);
  if (failed.length > 0) {
    console.error('Failed checks:');
    for (const f of failed) {
      console.error(` - ${f.name}: ${f.details}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Shanaxon MCP E2E verification crashed:', err);
  process.exit(1);
});
