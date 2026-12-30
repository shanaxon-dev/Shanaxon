/**
 * shanaxon verify <file> — glass-box inspection of a compressed file.
 *
 * Reads the last session log to find the file's entry, then re-runs the
 * quality gate signal breakdown so the developer can see exactly:
 *   - what was preserved (exports, imports, signatures, constraint comments)
 *   - what was elided (function bodies, inline comments)
 *   - quality gate score and threshold
 *   - retrieve hash to restore full source
 */

import * as path from 'path';
import { promises as fs } from 'fs';
import { readLastSession, SessionLogEntry } from '../core/sessionLog';
import { evaluateQualityGate } from '../intelligence/qualityGate';
import { CodeCompressionEngine } from '../core/parser';
import { TaskProfile } from '../types';

export interface VerifyOptions {
  json?: boolean;
  workspaceRoot?: string;
}

function sep(width = 60): string {
  return '─'.repeat(width);
}

function pad(s: string, width: number): string {
  if (s.length >= width) return s.slice(0, width - 1) + '…';
  return s + ' '.repeat(width - s.length);
}

/** Counts how many function/method bodies were elided in the compressed content. */
function countElidedBodies(original: string, compressed: string): number {
  // Bodies are replaced with /* ... */ or { /* ... */ }
  const elidedPattern = /\/\*\s*\.\.\.\s*\*\//g;
  const inCompressed = (compressed.match(elidedPattern) || []).length;
  const inOriginal = (original.match(elidedPattern) || []).length;
  return Math.max(0, inCompressed - inOriginal);
}

/** Counts non-constraint inline comments stripped (approximation). */
function countStrippedComments(original: string, compressed: string): number {
  const commentPattern = /\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  const origComments = (original.match(commentPattern) || []).length;
  const compComments = (compressed.match(commentPattern) || []).length;
  return Math.max(0, origComments - compComments);
}

/** Extracts exported symbol names from source code (regex-based). */
function extractExports(text: string): string[] {
  const matches: string[] = [];
  const exportRegex = /\bexport\s+(?:default\s+)?(?:async\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
  for (const m of text.matchAll(exportRegex)) {
    if (m[1]) matches.push(m[1]);
  }
  return [...new Set(matches)];
}

/** Extracts import paths from source code. */
function extractImports(text: string): string[] {
  const matches: string[] = [];
  for (const m of text.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    if (m[1]) matches.push(m[1]);
  }
  return [...new Set(matches)];
}

export async function runVerify(argv: string[]): Promise<void> {
  const options: VerifyOptions = { workspaceRoot: process.cwd() };
  let targetFile = '';

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') options.json = true;
    else if (a === '--root' && argv[i + 1]) options.workspaceRoot = argv[++i];
    else if (!a.startsWith('-')) targetFile = a;
  }

  if (!targetFile) {
    console.error('Usage: shanaxon verify <file>');
    process.exitCode = 1;
    return;
  }

  const workspaceRoot = options.workspaceRoot!;
  const session = await readLastSession(workspaceRoot);

  if (!session) {
    console.error('No session recorded yet. Run your AI agent with Shanaxon active first.');
    process.exitCode = 1;
    return;
  }

  // Resolve target file to absolute path and try to match session entry.
  const absTarget = path.isAbsolute(targetFile)
    ? path.resolve(targetFile)
    : path.resolve(workspaceRoot, targetFile);

  const entry: SessionLogEntry | undefined = session.entries.find((e) => {
    // Match by absolute path, relative path, or basename.
    return (
      path.resolve(e.filePath) === absTarget ||
      path.resolve(workspaceRoot, e.relativePath) === absTarget ||
      path.basename(e.filePath) === path.basename(targetFile)
    );
  });

  if (!entry) {
    console.error(`'${targetFile}' was not found in the last session.`);
    console.error(`Run 'shanaxon last' to see which files were processed.`);
    process.exitCode = 1;
    return;
  }

  // Read original file content.
  let originalContent = '';
  try {
    originalContent = await fs.readFile(entry.filePath, 'utf-8');
  } catch {
    console.error(`Could not read original file: ${entry.filePath}`);
    process.exitCode = 1;
    return;
  }

  // Re-compress at the same tier to get the compressed content.
  let compressedContent = originalContent;
  if (entry.tier !== 'baseline' && entry.tier !== 'omitted') {
    try {
      const engine = new CodeCompressionEngine();
      await engine.init();
      compressedContent = await engine.compress(
        originalContent,
        entry.filePath,
        entry.tier as 'normal' | 'medium' | 'aggressive',
      );
    } catch {
      compressedContent = originalContent;
    }
  }

  // Run quality gate signals.
  const taskProfile: TaskProfile = {
    taskType: 'unknown',
    complexityScore: 0.5,
    confidence: 0.8,
    detectedKeywords: [],
    recommendedBudgetMultiplier: 1.0,
    minRetentionThreshold: 0.80,
    reasoning: 'verify command',
  };

  const qg = evaluateQualityGate(
    originalContent,
    compressedContent,
    taskProfile,
    entry.tier === 'baseline' || entry.tier === 'omitted' ? 'normal' : entry.tier as any,
    0.80,
  );

  // Compute preservation details.
  const origExports = extractExports(originalContent);
  const compExports = extractExports(compressedContent);
  const preservedExports = origExports.filter((e) => compExports.includes(e));

  const origImports = extractImports(originalContent);
  const compImports = extractImports(compressedContent);
  const preservedImports = origImports.filter((i) => compImports.includes(i));

  const elidedBodies = countElidedBodies(originalContent, compressedContent);
  const strippedComments = countStrippedComments(originalContent, compressedContent);

  if (options.json) {
    console.log(JSON.stringify({
      file: entry.relativePath,
      tier: entry.tier,
      originalTokens: entry.originalTokens,
      compressedTokens: entry.compressedTokens,
      reductionPct: entry.reductionPct,
      qualityScore: qg.score,
      qualityPassed: qg.passed,
      qualityThreshold: 0.80,
      signals: qg.signals,
      preserved: {
        exports: preservedExports.length,
        exportNames: preservedExports,
        imports: preservedImports.length,
        importPaths: preservedImports,
      },
      elided: {
        functionBodies: elidedBodies,
        inlineComments: strippedComments,
      },
      retrieveHash: entry.retrieveHash,
    }, null, 2));
    return;
  }

  // Render human-readable report.
  const lines: string[] = [];
  lines.push('');
  lines.push(`  ${sep()}`);
  lines.push(`  shanaxon verify — ${entry.relativePath}`);
  lines.push(`  ${sep()}`);
  lines.push(`  Compression tier  : ${entry.tier}`);
  lines.push(`  Original tokens   : ${entry.originalTokens.toLocaleString()}  (BPE cl100k_base)`);
  lines.push(`  Served tokens     : ${entry.compressedTokens.toLocaleString()}`);
  lines.push(`  Reduction         : ${entry.reductionPct.toFixed(1)}%`);
  lines.push(`  ${sep()}`);
  lines.push(`  What was preserved:`);
  lines.push(
    `    ${qg.passed ? '✓' : '~'}  ${preservedExports.length}/${origExports.length} exported symbols`,
  );
  if (preservedExports.length > 0 && preservedExports.length <= 8) {
    lines.push(`       ${preservedExports.join(', ')}`);
  }
  lines.push(
    `    ${qg.signals?.dependencyScore === 1.0 ? '✓' : '~'}  ${preservedImports.length}/${origImports.length} import statements`,
  );
  lines.push(
    `    ${(qg.signals?.signatureScore ?? 0) >= 0.95 ? '✓' : '~'}  Function signatures  (score: ${((qg.signals?.signatureScore ?? 0) * 100).toFixed(0)}%)`,
  );
  lines.push(
    `    ${(qg.signals?.constraintCommentScore ?? 0) === 1.0 ? '✓' : '⚠'}  Constraint comments (IMPORTANT/CRITICAL/MUST)  (score: ${((qg.signals?.constraintCommentScore ?? 0) * 100).toFixed(0)}%)`,
  );
  lines.push(`  ${sep()}`);
  lines.push(`  What was elided:`);
  if (elidedBodies > 0) {
    lines.push(`    ~  ${elidedBodies} function/method body${elidedBodies === 1 ? '' : 'ies'} → replaced with /* ... */`);
  }
  if (strippedComments > 0) {
    lines.push(`    ~  ${strippedComments} inline/block comment${strippedComments === 1 ? '' : 's'} (non-constraint)`);
  }
  if (elidedBodies === 0 && strippedComments === 0) {
    lines.push(`    (nothing — served as-is or only whitespace trimmed)`);
  }
  lines.push(`  ${sep()}`);
  lines.push(
    `  Quality gate score: ${qg.score.toFixed(4)}  (threshold: 0.800)  ${qg.passed ? '✓ PASSED' : '✗ FAILED — served safer tier'}`,
  );

  if (entry.retrieveHash) {
    lines.push(`  ${sep()}`);
    lines.push(`  To restore full source in your next agent session:`);
    lines.push(`    Use MCP tool: retrieve_original  hash: ${entry.retrieveHash}`);
  }

  lines.push('');
  console.log(lines.join('\n'));
}
