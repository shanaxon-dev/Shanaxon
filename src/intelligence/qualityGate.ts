import { CompressionTier, TaskProfile } from '../types';

export interface QualityGateResult {
  passed: boolean;
  score: number;          // 0.0 - 1.0
  retentionPct: number;   // 0.0 - 100.0
  warnings: string[];
  fallbackTier?: CompressionTier;
  reason: string;
  signals?: {
    symbolScore: number;
    dependencyScore: number;
    signatureScore: number;
    constraintCommentScore: number;
    apiRetentionScore?: number;
  };
}

const CODE_KEYWORDS = new Set([
  'function', 'return', 'const', 'let', 'var', 'import', 'export', 'class',
  'interface', 'type', 'async', 'await', 'from', 'default', 'public', 'private',
  'protected', 'extends', 'implements', 'static', 'readonly', 'false', 'true',
  'null', 'undefined', 'void', 'number', 'string', 'boolean', 'any', 'object',
  'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'try', 'catch', 'throw'
]);

/**
 * Extracts key technical identifiers (code symbols, camelCase, snake_case, uppercase constants) from text,
 * filtering out standard programming language reserved keywords.
 */
function extractIdentifiers(text: string): Set<string> {
  const matches = text.match(/[A-Za-z_][A-Za-z0-9_]{2,}/g) || [];
  const filtered = matches
    .map(m => m.toLowerCase())
    .filter(m => !CODE_KEYWORDS.has(m));
  return new Set(filtered);
}

/**
 * Extracts dependency import module names.
 */
function extractDependencies(text: string): Set<string> {
  const deps = new Set<string>();
  const importMatches = text.matchAll(/(?:from|require\()\s*['"]([^'"]+)['"]/g);
  for (const match of importMatches) {
    if (match[1]) deps.add(match[1].toLowerCase());
  }
  return deps;
}

const CONTROL_FLOW_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'catch', 'try', 'finally',
  'with', 'return', 'typeof', 'instanceof', 'void', 'delete', 'new', 'throw',
  'await', 'yield', 'import', 'export', 'super', 'this', 'in', 'of'
]);

/**
 * Removes line and block comments while preserving string literals and line breaks.
 * Comments must not contribute identifiers to the retention signal: stripping
 * comments is a safe optimization and must not make the quality gate reject it.
 */
function stripCommentsPreserveStrings(text: string): string {
  let out = '';
  let i = 0;
  let mode: 'code' | 'single' | 'double' | 'template' = 'code';

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (mode === 'code') {
      if (ch === '/' && next === '/') {
        while (i < text.length && text[i] !== '\n') i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
          if (text[i] === '\n') out += '\n';
          i++;
        }
        i += 2;
        continue;
      }
      if (ch === "'") {
        mode = 'single';
        out += ch;
        i++;
        continue;
      }
      if (ch === '"') {
        mode = 'double';
        out += ch;
        i++;
        continue;
      }
      if (ch === '`') {
        mode = 'template';
        out += ch;
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    out += ch;
    if (ch === '\\' && i + 1 < text.length) {
      out += text[i + 1];
      i += 2;
      continue;
    }
    if (
      (mode === 'single' && ch === "'") ||
      (mode === 'double' && ch === '"') ||
      (mode === 'template' && ch === '`')
    ) {
      mode = 'code';
    }
    i++;
  }

  return out;
}

/**
 * Splits a parameter list on top-level commas, respecting nested brackets,
 * generics, and quotes.
 */
function splitTopLevelParams(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  let quote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < input.length) {
        current += input[i + 1];
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{' || ch === '<') depth++;
    else if (ch === ')' || ch === ']' || ch === '}' || ch === '>') depth = Math.max(0, depth - 1);

    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim().length > 0) parts.push(current);
  return parts;
}

/**
 * Extracts a parameter name from a single parameter declaration such as
 * `amount: number = 0`, `...args: string[]`, or `token`.
 * Returns null for destructured patterns and reserved/control keywords.
 */
function extractParamName(rawParam: string): string | null {
  let p = rawParam.trim();
  if (!p) return null;

  // Strip leading decorators/modifiers and rest syntax repeatedly.
  p = p.replace(/^(?:\.\.\.|@[\w.]+|readonly|public|private|protected|override)\s*/g, '');
  if (!p) return null;

  // Destructured object/array parameters are not single identifiers.
  if (p.startsWith('{') || p.startsWith('[')) return null;

  const match = p.match(/^([A-Za-z_$][\w$]*)/);
  if (!match) return null;

  const name = match[1];
  const lowered = name.toLowerCase();
  if (CODE_KEYWORDS.has(lowered) || CONTROL_FLOW_KEYWORDS.has(lowered)) return null;
  return lowered;
}

/**
 * Extracts parameter names from real function/method/arrow signatures only.
 * Control-flow constructs (if/for/while/switch/catch) are explicitly excluded.
 */
function extractSignatureParams(text: string): Set<string> {
  const params = new Set<string>();

  const addParamList = (list: string | undefined) => {
    if (!list) return;
    for (const raw of splitTopLevelParams(list)) {
      const name = extractParamName(raw);
      if (name) params.add(name);
    }
  };

  const isControlName = (name: string) =>
    CODE_KEYWORDS.has(name.toLowerCase()) || CONTROL_FLOW_KEYWORDS.has(name.toLowerCase());

  // Named function declarations/expressions (with optional generics).
  for (const match of text.matchAll(/\bfunction\s*\*?\s*[A-Za-z_$][\w$]*\s*(?:<[^(){};]*>)?\s*\(([^()]*)\)/g)) {
    addParamList(match[1]);
  }
  // Anonymous function expressions.
  for (const match of text.matchAll(/\bfunction\s*\*?\s*(?:<[^(){};]*>)?\s*\(([^()]*)\)/g)) {
    addParamList(match[1]);
  }
  // Python def / Rust fn / Go func declarations.
  for (const match of text.matchAll(/\b(?:def|fn|func)\s+[A-Za-z_$][\w$]*\s*(?:<[^(){};]*>)?\s*\(([^()]*)\)/g)) {
    addParamList(match[1]);
  }
  // Parenthesized arrow functions: (a, b) => ... / (a: T): R => ...
  for (const match of text.matchAll(/\(([^()]*)\)\s*(?::\s*[^=>{;]+)?=>/g)) {
    addParamList(match[1]);
  }
  // Single-identifier arrow functions: x => ...
  for (const match of text.matchAll(/(?:^|[=(,]\s*)([A-Za-z_$][\w$]*)\s*=>/g)) {
    if (match[1] && !isControlName(match[1])) params.add(match[1].toLowerCase());
  }
  // Method / constructor / function definitions: optional modifiers name(...) [: T] {
  for (const match of text.matchAll(
    /(?:^|[\n;}])\s*(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set|final|synchronized|virtual|internal)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^(){};]*>)?\s*\(([^()]*)\)\s*(?::\s*[^={;]+)?\s*\{/g
  )) {
    if (match[1] && isControlName(match[1])) continue;
    addParamList(match[2]);
  }

  return params;
}

function containsIdentifier(text: string, identifier: string): boolean {
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

/**
 * Extracts declared API-surface symbols: functions, classes, interfaces, types,
 * enums, structs/traits/defs/fns, top-level or exported constants, and class methods.
 * This is the part of a code file a consumer/LLM most needs preserved verbatim.
 */
function extractDeclaredSymbols(text: string): Set<string> {
  const symbols = new Set<string>();

  const typeDeclRegex =
    /\b(?:function|class|interface|type|enum|struct|trait|protocol|object|def|fn|func)\s+([A-Za-z_$][\w$]*)/g;
  for (const match of text.matchAll(typeDeclRegex)) {
    if (match[1] && !CODE_KEYWORDS.has(match[1].toLowerCase())) {
      symbols.add(match[1].toLowerCase());
    }
  }

  // Top-level variable declarations (column 0 only, avoids function/block locals).
  const topLevelVarRegex =
    /(?:^|\n)(?:export\s+)?(?:default\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  for (const match of text.matchAll(topLevelVarRegex)) {
    if (match[1] && !CODE_KEYWORDS.has(match[1].toLowerCase())) {
      symbols.add(match[1].toLowerCase());
    }
  }

  // Class fields at shallow indentation (public/private/protected/static/readonly).
  const fieldRegex =
    /(?:^|\n)[ \t]{1,4}(?:(?:public|private|protected|static|readonly)\s+)+([A-Za-z_$][\w$]*)/g;
  for (const match of text.matchAll(fieldRegex)) {
    if (match[1] && !CODE_KEYWORDS.has(match[1].toLowerCase())) {
      symbols.add(match[1].toLowerCase());
    }
  }

  // Exported declarations are public API regardless of nesting.
  const exportRegex = /\bexport\s+(?:default\s+)?(?:async\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
  for (const match of text.matchAll(exportRegex)) {
    if (match[1] && !CODE_KEYWORDS.has(match[1].toLowerCase())) {
      symbols.add(match[1].toLowerCase());
    }
  }

  // Class methods / constructors.
  const methodRegex =
    /(?:^|[\n;}])\s*(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^(){};]*>)?\s*\([^()]*\)\s*(?::\s*[^={;]+)?\s*\{/g;
  for (const match of text.matchAll(methodRegex)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    if (CODE_KEYWORDS.has(name) || CONTROL_FLOW_KEYWORDS.has(name)) continue;
    symbols.add(name);
  }

  return symbols;
}

/**
 * Extracts constraint comment keywords.
 */
function extractConstraintComments(text: string): Set<string> {
  const constraints = new Set<string>();
  const commentLines = text.match(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g) || [];
  for (const comment of commentLines) {
    if (/IMPORTANT|CRITICAL|DO NOT|MUST|WARNING|SECURITY/i.test(comment)) {
      const words = comment.match(/[A-Za-z_][A-Za-z0-9_]{2,}/g) || [];
      for (const w of words) {
        if (/IMPORTANT|CRITICAL|DO NOT|MUST|WARNING|SECURITY/i.test(w)) {
          constraints.add(w.toLowerCase());
        }
      }
    }
  }
  return constraints;
}

// ─── Request-scoped cache ────────────────────────────────────────────────────
// Avoids redundant computation when the same (original, compressed, tier, floor)
// tuple is evaluated more than once within a single request.
// Pass a shared Map created per-request; omit it to skip caching.

function makeCacheKey(
  original: string,
  compressed: string,
  tier: CompressionTier,
  floor: number,
): string {
  // A lightweight key: lengths + first/last 32 chars + tier + floor.
  // Full content hashing is unnecessary for a per-request cache; collision
  // risk within a single request is negligible.
  const oSnip = original.slice(0, 32) + original.slice(-32);
  const cSnip = compressed.slice(0, 32) + compressed.slice(-32);
  return `${original.length}:${oSnip}|${compressed.length}:${cSnip}|${tier}|${floor}`;
}

/**
 * Evaluates whether an optimization output meets multi-signal quality gate safety criteria.
 * Signals assessed: API-Surface Retention (30%), Full Symbol Retention (20%), Dependency Retention (20%),
 * Signature Parameter Retention (20%), Constraint Comments (10%).
 *
 * @param requestCache  Optional request-scoped Map for deduplication. Create one Map per
 *                      request and pass it to every evaluateQualityGate call in that request.
 *                      Omit (or pass undefined) to skip caching.
 */
export function evaluateQualityGate(
  originalContent: string,
  compressedContent: string,
  taskProfile: TaskProfile,
  requestedTier: CompressionTier = 'aggressive',
  minRetentionScore?: number,
  requestCache?: Map<string, QualityGateResult>,
): QualityGateResult {
  const warnings: string[] = [];
  const threshold = minRetentionScore ?? taskProfile.minRetentionThreshold ?? 0.80;

  // ── Request-scoped cache check ───────────────────────────────────────────
  if (requestCache) {
    const key = makeCacheKey(originalContent, compressedContent, requestedTier, threshold);
    const cached = requestCache.get(key);
    if (cached) return cached;
    // Store result after computation (see bottom of function).
    // We capture the key and store inline at the return site.
    const result = _evaluateQualityGateInner(
      originalContent, compressedContent, taskProfile, requestedTier, threshold, warnings,
    );
    requestCache.set(key, result);
    return result;
  }

  return _evaluateQualityGateInner(
    originalContent, compressedContent, taskProfile, requestedTier, threshold, warnings,
  );
}

/**
 * Inner implementation — called by evaluateQualityGate after cache check.
 * Not exported; use evaluateQualityGate.
 */
function _evaluateQualityGateInner(
  originalContent: string,
  compressedContent: string,
  taskProfile: TaskProfile,
  requestedTier: CompressionTier,
  threshold: number,
  _warnings: string[],  // warnings array passed in but rebuilt fresh below
): QualityGateResult {
  const warnings: string[] = [];

  if (!originalContent || originalContent.trim().length === 0) {
    return {
      passed: true,
      score: 1.0,
      retentionPct: 100,
      warnings: [],
      reason: 'Empty original content, quality gate passed by default.'
    };
  }

  // Comments are stripped before identifier extraction: comment removal is a
  // safe optimization and should not be penalized as symbol loss.
  const originalCode = stripCommentsPreserveStrings(originalContent);
  const compressedCode = stripCommentsPreserveStrings(compressedContent);

  const origIdentifiers = extractIdentifiers(originalCode);
  const compIdentifiers = extractIdentifiers(compressedCode);

  // If content has no code identifiers (e.g. log output, non-code text), abstain from quality gate check
  if (origIdentifiers.size === 0) {
    return {
      passed: true,
      score: 1.0,
      retentionPct: 100,
      warnings: [],
      reason: 'Abstained: No technical identifiers found in source content (non-code document).'
    };
  }

  // 1. Symbol Score
  let retainedSymbols = 0;
  for (const id of origIdentifiers) {
    if (compIdentifiers.has(id)) retainedSymbols++;
  }
  const symbolScore = retainedSymbols / origIdentifiers.size;

  // 2. Dependency Score
  const origDeps = extractDependencies(originalCode);
  const compDeps = extractDependencies(compressedCode);
  let dependencyScore = 1.0;
  if (origDeps.size > 0) {
    let retainedDeps = 0;
    for (const d of origDeps) {
      if (compDeps.has(d) || compressedCode.toLowerCase().includes(d)) retainedDeps++;
    }
    dependencyScore = retainedDeps / origDeps.size;
  }

  // 3. Signature Score
  const origParams = extractSignatureParams(originalCode);
  let signatureScore = 1.0;
  if (origParams.size > 0) {
    let retainedParams = 0;
    for (const p of origParams) {
      if (containsIdentifier(compressedCode, p)) retainedParams++;
    }
    signatureScore = retainedParams / origParams.size;
  }

  // 4. Constraint Comment Score
  const origConstraints = extractConstraintComments(originalContent);
  let constraintCommentScore = 1.0;
  if (origConstraints.size > 0) {
    let retainedConstraints = 0;
    for (const c of origConstraints) {
      if (compressedContent.toLowerCase().includes(c)) retainedConstraints++;
    }
    constraintCommentScore = retainedConstraints / origConstraints.size;
  }

  // 5. API-Surface Retention Score (declared functions/classes/types/methods/top-level bindings)
  const origDeclared = extractDeclaredSymbols(originalCode);
  const compDeclared = extractDeclaredSymbols(compressedCode);
  let apiRetentionScore = 1.0;
  if (origDeclared.size > 0) {
    let retainedDeclared = 0;
    for (const sym of origDeclared) {
      if (compDeclared.has(sym) || containsIdentifier(compressedCode, sym)) retainedDeclared++;
    }
    apiRetentionScore = retainedDeclared / origDeclared.size;
  }

  // Composite Weighted Score:
  // 30% API-surface retention, 20% full identifier retention, 20% dependency retention,
  // 20% signature parameter retention, 10% constraint comments.
  const score = Number((
    0.30 * apiRetentionScore +
    0.20 * symbolScore +
    0.20 * dependencyScore +
    0.20 * signatureScore +
    0.10 * constraintCommentScore
  ).toFixed(4));

  const retentionPct = Number((score * 100).toFixed(1));

  // Determine fallback tier if failed
  let fallbackTier: CompressionTier | undefined = undefined;
  if (requestedTier === 'aggressive') {
    fallbackTier = 'medium';
  } else if (requestedTier === 'medium') {
    fallbackTier = 'normal';
  }

  const passed = score >= threshold;

  const signalSummary = `API retention: ${Math.round(apiRetentionScore * 100)}%, Symbol retention: ${Math.round(symbolScore * 100)}%, Dependency retention: ${Math.round(dependencyScore * 100)}%, Signature retention: ${Math.round(signatureScore * 100)}%, Constraint comments: ${Math.round(constraintCommentScore * 100)}%.`;
  let reason = `Quality gate passed (Score: ${score}, Threshold: ${threshold}). ${signalSummary}`;

  if (!passed) {
    reason = `Quality gate REJECTED optimization (Score: ${score} < ${threshold}). ${signalSummary} Escalating tier to '${fallbackTier || 'normal'}'.`;
    warnings.push(reason);
  }

  return {
    passed,
    score,
    retentionPct,
    warnings,
    fallbackTier: passed ? undefined : fallbackTier,
    reason,
    signals: {
      symbolScore: Number(symbolScore.toFixed(4)),
      dependencyScore: Number(dependencyScore.toFixed(4)),
      signatureScore: Number(signatureScore.toFixed(4)),
      constraintCommentScore: Number(constraintCommentScore.toFixed(4)),
      apiRetentionScore: Number(apiRetentionScore.toFixed(4))
    }
  };
}
