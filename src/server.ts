import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError
} from '@modelcontextprotocol/sdk/types.js';
import * as path from 'path';
import { promises as fs } from 'fs';
import { performance } from 'perf_hooks';
import { CodeCompressionEngine } from './core/parser';
import { isSensitiveFile, normalizePath } from './core/guardrails';
import { WorkspaceIndexer } from './core/workspaceIndexer';
import { AstCache } from './core/cache';
import { ImportGraph } from './core/importGraph';
import { ImportGraphCache } from './core/importGraphCache';
import { enforceBudget, estimateTokens } from './core/budgetManager';
import { EmbeddingRanker } from './core/embeddingRanker';
import { MetricsCollector, formatSessionSummaryText } from './telemetry/metricsCollector';
import { renderDashboard } from './telemetry/terminalConsole';
import { loadConfig, getConfig } from './core/configLoader';
import { getLanguageInfoForFile } from './core/languageRegistry';
import { getGitAwareTier } from './core/gitAwareTier';
import { WorkspaceManager } from './core/workspaceManager';
import { UsageTracker } from './core/usageTracker';
import { getAutoTunedTier } from './core/tierTuner';
import { getPackageVersion } from './version';
import { appendSessionEntry, extractRetrieveHash } from './core/sessionLog';
import { getFileDiffContext } from './core/diffContext';
import { ImportanceScorer } from './core/importanceScorer';
import { HybridRanker } from './core/hybridRanker';
import { routePrompt } from './middleware/promptRouter';
import { pruneHistory } from './middleware/historyPruner';

// Shanaxon v2 Revolutionary Extensions
import { RetrieveCache } from './core/retrieveCache';
import { SmartCrusher } from './core/smartCrusher';
import { CacheAligner } from './core/cacheAligner';
import { getTersePrompt } from './core/terseMode';
import { SchemaCompressor } from './core/schemaCompressor';
import { ContextReceiptGenerator, FileReceiptEntry } from './core/contextReceipt';
import {
  resolveMaxTokenBudget,
  renderReceiptedResponse,
} from './core/responseBudget';

// Shanaxon v6.1 Context Intelligence & Capability Equalization Extensions
import { classifyTask } from './intelligence/taskUnderstanding';
import { getModelPolicy, adjustTierForModel } from './intelligence/modelPolicy';
import { storeMemory, recallMemory, listMemory, deleteMemory } from './intelligence/criticalMemory';
import { scoreContextImportance, RawContextInput } from './intelligence/contextImportanceEngine';
import { evaluateEvidence } from './intelligence/evidenceLayer';
import { equalizeContext } from './intelligence/capabilityEqualizer';
import { evaluateQualityGate, QualityGateResult } from './intelligence/qualityGate';
import { detectAgentFailure } from './intelligence/failureDetector';
import { runBenchmarkSuite } from './benchmark/benchmarkRunner';
import {
  createOptimizationReceipt,
  getLastOptimizationReceipt,
  setLastOptimizationReceipt
} from './intelligence/optimizationMetadata';
import { evaluateEconomicDecision, OptimizableTier } from './intelligence/economicDecisionService';
import { EconomicsAggregator } from './intelligence/economicsAggregator';
import { CompressionTier, ContextItemDisposition, OptimizationReceipt, TaskProfile, WorkspaceConfig } from './types';

function globToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regexStr = '^' + escaped.replace(/\\\*\\\*/g, '.*').replace(/\\\*/g, '[^/]*') + '$';
  return new RegExp(regexStr);
}

function isPinned(filePath: string, alwaysInclude: string[], workspaceRoot: string): boolean {
  const relPath = path.relative(workspaceRoot, filePath).replace(/\\/g, '/');
  return alwaysInclude.some((pattern) => {
    const regex = globToRegex(pattern);
    return regex.test(relPath);
  });
}

export class McpCompressionServer {
  public server: Server;
  private engine: CodeCompressionEngine;
  private cache: AstCache;
  private embeddingRanker: EmbeddingRanker;
  private metricsCollector: MetricsCollector;
  private workspaceManager!: WorkspaceManager;
  private usageTracker!: UsageTracker;
  private importanceScorer: ImportanceScorer;
  private hybridRanker: HybridRanker;

  // v2 Engines
  private retrieveCache = new RetrieveCache();
  private smartCrusher = new SmartCrusher();
  private cacheAligner = new CacheAligner();
  private schemaCompressor = new SchemaCompressor();
  private receiptGenerator = new ContextReceiptGenerator();

  private workspaceRoot: string;
  private isInitialized = false;

  constructor() {
    this.workspaceRoot = path.resolve(process.cwd());
    this.engine = new CodeCompressionEngine();
    this.cache = new AstCache();
    this.embeddingRanker = new EmbeddingRanker();
    this.metricsCollector = new MetricsCollector(this.workspaceRoot);
    this.importanceScorer = new ImportanceScorer();
    this.hybridRanker = new HybridRanker();
    
    this.server = new Server(
      {
        name: 'shanaxon-mcp',
        version: getPackageVersion(),
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
  }

  private async ensureInitialized(): Promise<void> {
    if (this.isInitialized) return;
    
    const config = await loadConfig(this.workspaceRoot);
    this.workspaceManager = new WorkspaceManager(this.workspaceRoot, config.workspaces || []);
    this.usageTracker = new UsageTracker(this.workspaceRoot);

    if (config.cachePath) {
      this.cache = new AstCache(config.maxCacheSizeMb * 20, config.cachePath);
    }
    
    await this.cache.loadFromDisk();
    await this.retrieveCache.loadFromDisk();
    EconomicsAggregator.getInstance().setLedgerPath(
      path.resolve(this.workspaceRoot, '.shanaxon', 'economics_ledger.json')
    );
    await this.engine.init();

    this.isInitialized = true;
  }

  private isLexicallyInWorkspace(targetPath: string): boolean {
    const absTarget = path.isAbsolute(targetPath)
      ? path.resolve(targetPath)
      : path.resolve(this.workspaceRoot, targetPath);
    return this.workspaceManager.getWorkspaceRoots().some((root) => {
      const rel = path.relative(root, absTarget);
      return !rel.startsWith('..') && !path.isAbsolute(rel);
    });
  }

  private async resolveAuthorizedPath(rawPath: string, requireExisting = true): Promise<{ normalizedPath: string; workspaceRoot: string }> {
    if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid params: a non-empty path string is required.');
    }
    // Always normalize to an absolute path. Relative paths are resolved against
    // the primary workspace so cache keys, retrieve hashes, and receipts stay
    // stable across sessions regardless of how the caller spelled the path.
    const normalizedPath = path.resolve(this.workspaceRoot, normalizePath(rawPath));
    if (isSensitiveFile(normalizedPath)) {
      throw new McpError(ErrorCode.InvalidParams, `Access Denied: Sensitive file blocked by Shanaxon guardrails: ${normalizedPath}`);
    }
    if (!this.isLexicallyInWorkspace(normalizedPath)) {
      throw new McpError(ErrorCode.InvalidParams, `Access Denied: Path is outside allowed workspace boundaries: ${normalizedPath}`);
    }

    const validatedRoot = await this.workspaceManager.validateFileAccess(normalizedPath);
    if (!validatedRoot) {
      if (!requireExisting) {
        return {
          normalizedPath,
          workspaceRoot: this.workspaceManager.findWorkspaceForFile(normalizedPath),
        };
      }
      throw new McpError(
        ErrorCode.InvalidParams,
        `Access Denied: Path is inaccessible, escaped workspace boundaries, or blocked: ${normalizedPath}`
      );
    }

    return { normalizedPath, workspaceRoot: validatedRoot };
  }

  private persistReceiptAsync(receipt: OptimizationReceipt): void {
    setLastOptimizationReceipt(receipt);
    Promise.resolve()
      .then(() => {
        EconomicsAggregator.getInstance().recordReceipt(receipt);
      })
      .catch(() => {});
  }

  /**
   * Builds (or returns a cached) ImportGraph for a given workspace root.
   * Each call that needs an import graph goes through ImportGraphCache, which:
   *  - Returns the cached graph when it was built within the last 60 seconds.
   *  - Serialises concurrent builds for the same workspace so only one crawl
   *    runs at a time, and all concurrent callers share the result.
   * This eliminates the race where concurrent calls called clear() on a shared
   * mutable instance and read a partially-built graph.
   */
  private async buildImportGraph(
    workspaceRoot: string,
    files: string[],
    forceRebuild = false,
  ): Promise<ImportGraph> {
    await this.ensureInitialized();
    const parser = this.engine.getParser()!;
    const loadedLanguages = this.engine.getLoadedLanguages();

    return ImportGraphCache.getInstance().getOrBuild(
      workspaceRoot,
      parser,
      async (graph: ImportGraph) => {
        graph.setWorkspaceFiles(files);
        for (const file of files) {
          try {
            const code = await fs.readFile(file, 'utf-8');
            await graph.parseFileImports(file, code, loadedLanguages);
          } catch {}
        }
      },
      forceRebuild,
    );
  }

  private async getEmbeddingRanker(): Promise<EmbeddingRanker> {
    await this.ensureInitialized();
    await this.embeddingRanker.init();
    return this.embeddingRanker;
  }

  private setupHandlers() {
    // 1. List available tools (22 total)
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      return {
        tools: [
          {
            name: 'fetch_optimized_repository_map',
            description:
              'Maps a local directory inside the workspace (respecting gitignore) into a compressed code map with PageRank context ranking. Best for broad exploration when target files are unknown. For localized bug fixes, start with get_blast_radius, get_file_diff_context, and targeted read_optimized_file instead of scanning the whole repository. Reuse returned maps; if the receipt reports omitted files, narrow directoryPath or raise maxTokenBudget rather than repeating the same whole-repository request.',
            inputSchema: {
              type: 'object',
              properties: {
                directoryPath: {
                  type: 'string',
                  description: 'The directory path to scan. Prefer a specific subdirectory (for example "src/billing") for targeted work instead of "." unless whole-repository exploration is needed.',
                },
                level: {
                  type: 'string',
                  enum: ['normal', 'medium', 'aggressive'],
                  description: 'Compression tier level (default: medium). Use normal to retain full code, medium for exploration, aggressive only when token pressure is high; retrieve omitted details when needed.',
                },
                maxTokenBudget: {
                  type: 'number',
                  description: 'Optional hard maximum token budget for the complete emitted response (minimum 4; measured by the local heuristic tokenizer). Tiers escalate and low-importance files are omitted as needed. If files are omitted, narrow directoryPath or raise this budget instead of repeating the same whole-repository map request.',
                },
                semanticQuery: {
                  type: 'string',
                  description: 'Optional search query to rank files semantically before budget optimization.',
                },
                activePrompt: {
                  type: 'string',
                  description: 'Optional active user prompt to extract mentioned symbols and auto-pin relevant files.',
                },
              },
              required: ['directoryPath'],
            },
          },
          {
            name: 'read_optimized_file',
            description:
              'Reads one local source file as AST-optimized compressed content. Prefer this over whole-repository maps for targeted work. Default tier is medium (keeps signatures/types and emits a reversible marker). Use normal when editing a file or exact control flow matters; use aggressive only for disposable exploration. If compressed output omits details, call retrieve_original with its marker hash.',
            inputSchema: {
              type: 'object',
              properties: {
                filePath: {
                  type: 'string',
                  description: 'The path of the file to compress.',
                },
                compressionTier: {
                  type: 'string',
                  enum: ['normal', 'medium', 'aggressive'],
                  description: 'Compression tier level (default: medium). Use normal for precise edits, medium for exploration, aggressive only under high token pressure.',
                },
                maxTokenBudget: {
                  type: 'number',
                  description: 'Optional hard maximum token budget for the complete emitted response (minimum 4; measured by the local heuristic tokenizer). Tiers escalate and content may be omitted as needed.',
                },
              },
              required: ['filePath'],
            },
          },
          {
            name: 'get_file_diff_context',
            description:
              'Gets uncommitted staged and unstaged git changes of a file with surrounding context lines. Use this early for localized bug fixes; it is often much smaller than reading or mapping the full repository.',
            inputSchema: {
              type: 'object',
              properties: {
                filePath: {
                  type: 'string',
                  description: 'The path of the file to query diff context for.',
                },
                contextLines: {
                  type: 'number',
                  description: 'Optional context lines to show around each change hunk (default: 10).',
                },
              },
              required: ['filePath'],
            },
          },
          {
            name: 'reindex_workspace',
            description:
              'Pre-indexes workspace source files (respecting .gitignore), builds the import graph, and warms AST caches. Run once per session or after large workspace changes; avoid calling repeatedly for every task.',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
          {
            name: 'get_token_savings_report',
            description:
              'Returns how many tokens Shanaxon saved this session and an optional cost estimate. Token counts use BPE (cl100k_base) where available, local heuristic estimates as fallback. Token savings and cost figures are not provider-billed usage or verified total conversation-token savings. Cost estimate is shown only when pricingModel is configured in .shanaxon.json and pricing data is current (not stale).',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
          {
            name: 'prune_chat_history',
            description:
              'Prunes multi-turn context conversation history, collapsing long terminal output dumps and stack traces to preserve context tokens.',
            inputSchema: {
              type: 'object',
              properties: {
                messages: {
                  type: 'array',
                  description: 'Array of conversation messages with role ("user" | "assistant" | "system") and content string.',
                  items: {
                    type: 'object',
                    properties: {
                      role: { type: 'string' },
                      content: { type: 'string' },
                    },
                    required: ['role', 'content'],
                  },
                },
                maxTurns: {
                  type: 'number',
                  description: 'Maximum number of recent conversation turns to keep fully intact (default: 5).',
                },
              },
              required: ['messages'],
            },
          },

          // --- SHANAXON v2 REVOLUTIONARY TOOLS ---
          {
            name: 'retrieve_original',
            description:
              'Retrieves the complete original uncompressed source for a [shanaxon:retrieve hash=...] marker. Use only when compressed output omits exact logic you need. Server-side retrieval is an in-memory hash lookup, but very large original files still produce large responses; prefer normal tier or targeted reads for files you plan to edit.',
            inputSchema: {
              type: 'object',
              properties: {
                hash: {
                  type: 'string',
                  description: 'The 8-character hash from the retrieve marker.',
                },
              },
              required: ['hash'],
            },
          },
          {
            name: 'compress_output',
            description:
              'Compresses non-code content (JSON API responses, terminal output, build logs, stack traces) using content-type-aware crushing. Reduces token volume for repetitive/structured content while preserving errors and key data; savings vary by payload.',
            inputSchema: {
              type: 'object',
              properties: {
                content: {
                  type: 'string',
                  description: 'The raw non-code content to compress (JSON, logs, terminal output, stack trace).',
                },
              },
              required: ['content'],
            },
          },
          {
            name: 'stabilize_prompt',
            description:
              'Reorganizes a prompt by relocating dynamic values (timestamps, UUIDs, hashes, PIDs) to the end, keeping the static prefix stable for provider prompt caching where supported. Actual cost reduction depends on model and cache behavior.',
            inputSchema: {
              type: 'object',
              properties: {
                prompt: {
                  type: 'string',
                  description: 'The raw prompt text to cache-align.',
                },
              },
              required: ['prompt'],
            },
          },
          {
            name: 'get_terse_system_prompt',
            description:
              'Returns a system prompt instruction asking the LLM to respond concisely to reduce output tokens (which typically cost more than input tokens). Choose minimal, compact, or standard (no change); exact savings depend on model and task.',
            inputSchema: {
              type: 'object',
              properties: {
                level: {
                  type: 'string',
                  enum: ['minimal', 'compact', 'standard'],
                  description: 'Verbosity level (default: compact).',
                },
              },
            },
          },
          {
            name: 'compress_mcp_schemas',
            description:
              'Compresses MCP tool schema definitions to reduce schema bloat. Shortens descriptions, flattens nested types, and removes verbose metadata. Essential when using 5+ MCP servers that consume 10k+ tokens in tool definitions.',
            inputSchema: {
              type: 'object',
              properties: {
                schemas: {
                  type: 'string',
                  description: 'JSON string of the tool schema array to compress.',
                },
              },
              required: ['schemas'],
            },
          },
          {
            name: 'get_blast_radius',
            description:
              'Analyzes forward and reverse dependencies up to N hops for a file. Use before fetch_optimized_repository_map for localized changes; typically much cheaper than mapping the whole repository. Risk-rated by total affected files.',
            inputSchema: {
              type: 'object',
              properties: {
                filePath: {
                  type: 'string',
                  description: 'The file path to analyze blast radius for.',
                },
                maxHops: {
                  type: 'number',
                  description: 'Maximum dependency depth to traverse (default: 3).',
                },
              },
              required: ['filePath'],
            },
          },
          {
            name: 'get_context_receipt',
            description:
              'Returns the session audit trail of Shanaxon operations: files processed, tiers applied, and budget usage. Token savings are local heuristic estimates, not verified total client conversation-token savings.',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },

          // --- SHANAXON v6.1 CONTEXT INTELLIGENCE & CAPABILITY EQUALIZATION TOOLS ---
          {
            name: 'analyze_task',
            description:
              'Analyzes a prompt using deterministic classification and returns a structured TaskProfile (type, complexity, confidence, recommended budget multiplier) and ModelPolicy profile.',
            inputSchema: {
              type: 'object',
              properties: {
                prompt: {
                  type: 'string',
                  description: 'The user prompt or query to classify.',
                },
                modelName: {
                  type: 'string',
                  description: 'Optional active LLM model identifier (e.g., "claude-3-7-sonnet", "gpt-4o").',
                },
              },
              required: ['prompt'],
            },
          },
          {
            name: 'store_critical_memory',
            description:
              'Stores an architectural decision, constraint, dependency, or gotcha in persistent critical memory to preserve system constraints across sessions.',
            inputSchema: {
              type: 'object',
              properties: {
                category: {
                  type: 'string',
                  enum: ['decision', 'constraint', 'dependency', 'architecture', 'gotcha'],
                  description: 'Category of critical memory.',
                },
                title: {
                  type: 'string',
                  description: 'Short descriptive title of the memory.',
                },
                content: {
                  type: 'string',
                  description: 'Detailed explanation of the decision, constraint, or gotcha.',
                },
                priority: {
                  type: 'string',
                  enum: ['high', 'medium', 'low'],
                  description: 'Priority level (default: medium).',
                },
                tags: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Optional array of search tags.',
                },
              },
              required: ['category', 'title', 'content'],
            },
          },
          {
            name: 'recall_critical_memory',
            description:
              'Recalls matching critical memories for a prompt or query using keyword and relevance scoring.',
            inputSchema: {
              type: 'object',
              properties: {
                query: {
                  type: 'string',
                  description: 'Search query or prompt to match against stored memories.',
                },
                category: {
                  type: 'string',
                  enum: ['decision', 'constraint', 'dependency', 'architecture', 'gotcha'],
                  description: 'Optional category filter.',
                },
                limit: {
                  type: 'number',
                  description: 'Maximum number of memories to return (default: 10).',
                },
              },
              required: ['query'],
            },
          },
          {
            name: 'list_critical_memory',
            description:
              'Lists all stored critical memories in the workspace, optionally filtered by category.',
            inputSchema: {
              type: 'object',
              properties: {
                category: {
                  type: 'string',
                  enum: ['decision', 'constraint', 'dependency', 'architecture', 'gotcha'],
                  description: 'Optional category filter.',
                },
              },
            },
          },
          {
            name: 'delete_critical_memory',
            description:
              'Deletes a critical memory entry by ID.',
            inputSchema: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                  description: 'The unique ID of the memory entry to delete.',
                },
              },
              required: ['id'],
            },
          },
          {
            name: 'equalize_context',
            description:
              'Bridges capability gaps by automatically augmenting novice prompts with relevant architectural constraints, recalled memories, and diagnostic guidelines.',
            inputSchema: {
              type: 'object',
              properties: {
                prompt: {
                  type: 'string',
                  description: 'The user prompt to augment.',
                },
              },
              required: ['prompt'],
            },
          },
          {
            name: 'detect_agent_failure',
            description:
              'Analyzes prompt/response conversation turns to detect agent failure loops (repetitive retries, context exhaustion, missing dependency hallucination) and returns mitigation actions.',
            inputSchema: {
              type: 'object',
              properties: {
                history: {
                  type: 'array',
                  description: 'Array of conversation turn objects with role and prompt/response strings.',
                  items: {
                    type: 'object',
                    properties: {
                      role: { type: 'string' },
                      prompt: { type: 'string' },
                      response: { type: 'string' },
                    },
                    required: ['prompt'],
                  },
                },
              },
              required: ['history'],
            },
          },
          {
            name: 'run_benchmark',
            description:
              'Runs the Shanaxon 50-scenario deterministic benchmark suite validating task classification, model policies, memory operations, context scoring, evidence evaluation, quality gate, failure detection, and validation harness modules.',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
          {
            name: 'get_optimization_receipt',
            description:
              'Retrieves the last generated Shanaxon OptimizationReceipt containing quality gate status, token savings, evidence completeness, and execution telemetry.',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
      };
    });

    // 2. Call tool execution handler
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      await this.ensureInitialized();
      const config = getConfig();

      const { name, arguments: args } = request.params;

      try {
        if (name === 'fetch_optimized_repository_map') {
          const rawDirPath = requireStringArg(args, 'directoryPath');
          const level = ((optionalEnumArg(args, 'level', VALID_TIERS) as 'normal' | 'medium' | 'aggressive') || config.defaultTier);
          const budgetResolution = resolveMaxTokenBudget(args, config.maxTokenBudget);
          if (budgetResolution.error) {
            return {
              content: [{ type: 'text', text: budgetResolution.error }],
              isError: true,
            };
          }
          const maxBudget = budgetResolution.value;
          const semanticQuery = optionalStringArg(args, 'semanticQuery');
          const activePrompt = optionalStringArg(args, 'activePrompt');

          const { normalizedPath: normalizedDir, workspaceRoot: activeWorkspaceRoot } =
            await this.resolveAuthorizedPath(rawDirPath, true);
          const result = await this.fetchRepositoryMap(
            normalizedDir,
            level,
            maxBudget,
            hasExplicitArg(args, 'level'),
            activeWorkspaceRoot,
            semanticQuery,
            activePrompt
          );
          return {
            content: [{ type: 'text', text: result }],
          };
        }

        if (name === 'read_optimized_file') {
          const rawPath = requireStringArg(args, 'filePath');
          const hasExplicitTier = hasExplicitArg(args, 'compressionTier');
          const tier = ((optionalEnumArg(args, 'compressionTier', VALID_TIERS) as 'normal' | 'medium' | 'aggressive') || config.defaultTier);
          const budgetResolution = resolveMaxTokenBudget(args, config.maxTokenBudget);
          if (budgetResolution.error) {
            return {
              content: [{ type: 'text', text: budgetResolution.error }],
              isError: true,
            };
          }
          const maxBudget = budgetResolution.value;

          const { normalizedPath: normalizedFilePath } = await this.resolveAuthorizedPath(rawPath, false);

          let fileCode = '';
          try {
            fileCode = await fs.readFile(normalizedFilePath, 'utf-8');
          } catch {
            return {
              content: [{ type: 'text', text: `Error: File non-existent or inaccessible at path: ${normalizedFilePath}` }],
              isError: true,
            };
          }

          const { workspaceRoot: activeWorkspaceRoot } = await this.resolveAuthorizedPath(normalizedFilePath, true);

          const activePromptStr = optionalStringArg(args, 'activePrompt');
          const qualityFloor = config.economics?.qualityFloor ?? config.qualityGateMinRetention ?? 0.80;
          const taskProfile: TaskProfile = activePromptStr ? classifyTask(activePromptStr) : {
            taskType: 'unknown',
            complexityScore: 0.5,
            confidence: 0.5,
            detectedKeywords: [],
            recommendedBudgetMultiplier: 1.0,
            minRetentionThreshold: qualityFloor,
            reasoning: 'Default fallback task profile'
          };

          let activeTier: 'normal' | 'medium' | 'aggressive' | 'omitted' = tier;
          let compressedContent = '';
          let qualityPassed = true;
          let qualityScore = 1.0;
          let qualityWarnings: string[] = [];
          // Reserve retrieve-marker overhead up front so content selection
          // respects the cap including the CCR marker. The receipt footer is
          // best-effort: the final response pass drops it before omitting files
          // so tight budgets preserve file context whenever possible.
          const includeFooterByDefault = true;
          const markerReserveTokens =
            maxBudget !== undefined ? this.retrieveCache.markerOverheadTokens(normalizedFilePath) : 0;
          const contentBudget =
            maxBudget !== undefined
              ? Math.max(1, maxBudget - markerReserveTokens)
              : undefined;

          // Check AstCache for all 3 tiers; measure compression wall-clock time only on cache misses
          let cachedNormal = await this.cache.get(normalizedFilePath, 'normal', fileCode);
          let cachedMedium = await this.cache.get(normalizedFilePath, 'medium', fileCode);
          let cachedAggressive = await this.cache.get(normalizedFilePath, 'aggressive', fileCode);

          let optimizerDurationMs = 0;
          if (cachedNormal === null || cachedMedium === null || cachedAggressive === null) {
            const t0 = performance.now();
            if (cachedNormal === null) {
              cachedNormal = await this.engine.compress(fileCode, normalizedFilePath, 'normal');
            }
            if (cachedMedium === null) {
              cachedMedium = await this.engine.compress(fileCode, normalizedFilePath, 'medium');
            }
            if (cachedAggressive === null) {
              cachedAggressive = await this.engine.compress(fileCode, normalizedFilePath, 'aggressive');
            }
            optimizerDurationMs = Math.max(0, performance.now() - t0);
            await this.cache.set(
              normalizedFilePath,
              { normal: cachedNormal, medium: cachedMedium, aggressive: cachedAggressive },
              fileCode
            );
          }

          let pendingOptimizationReceipt: OptimizationReceipt | null = null;

          if (config.economics?.enabled !== false) {
            const candidateOutputs: Partial<Record<OptimizableTier, string>> =
              hasExplicitTier && tier === 'normal'
                ? { normal: cachedNormal }
                : hasExplicitTier && tier === 'medium'
                  ? { normal: cachedNormal, medium: cachedMedium }
                  : { normal: cachedNormal, medium: cachedMedium, aggressive: cachedAggressive };

            const decisionResult = evaluateEconomicDecision({
              workspaceRoot: activeWorkspaceRoot,
              config,
              activeModel: config.activeModel,
              baselineText: fileCode,
              filePath: normalizedFilePath,
              candidateOutputs,
              taskProfile,
              optimizerDurationMs,
              itemsIncluded: 1,
              itemsSummarized: 0,
              itemsOmitted: 0,
            });

            activeTier = decisionResult.selectedTier;
            compressedContent = decisionResult.outputText;
            qualityPassed = decisionResult.qualityPassed;
            qualityScore = decisionResult.qualityScore;
            qualityWarnings = decisionResult.warnings;

            if (contentBudget !== undefined && estimateTokens(compressedContent, normalizedFilePath) > contentBudget) {
              const { results } = await enforceBudget(
                [{ filePath: normalizedFilePath, code: fileCode }],
                this.engine,
                contentBudget,
                undefined,
                {
                  activeModel: config.activeModel,
                  enableQualityGate: config.enableQualityGate !== false,
                  taskProfile,
                  qualityGateMinRetention: qualityFloor,
                }
              );
              if (results.length > 0) {
                compressedContent = results[0].content;
                activeTier = results[0].tier;
              }
            }

            // The authoritative quality result comes from evaluateEconomicDecision,
            // which already ran the gate for every candidate tier before selection.
            // enforceBudget also gates quality at each escalation step.
            // No re-evaluation needed here — use the decision result directly.

            // Inject the CCR marker only after the final tier is locked in, so medium/
            // aggressive output is always reversible even when maxTokenBudget escalated it.
            if (activeTier !== 'normal' && activeTier !== 'omitted') {
              compressedContent = this.retrieveCache.injectMarker(
                compressedContent,
                fileCode,
                normalizedFilePath,
                activeTier
              );
            }

            // Keep the session receipt aligned with the final emitted content.
            const finalRawTokensEcon = estimateTokens(fileCode, normalizedFilePath);
            const finalCompTokensEcon = estimateTokens(compressedContent, normalizedFilePath);
            decisionResult.receipt.originalTokenEstimate = finalRawTokensEcon;
            decisionResult.receipt.finalTokenEstimate = finalCompTokensEcon;
            decisionResult.receipt.compressionRatio =
              finalCompTokensEcon > 0 ? parseFloat((finalRawTokensEcon / finalCompTokensEcon).toFixed(2)) : 1.0;
            decisionResult.receipt.savingsPct =
              finalRawTokensEcon > 0
                ? parseFloat((((finalRawTokensEcon - finalCompTokensEcon) / finalRawTokensEcon) * 100).toFixed(2))
                : 0;
            decisionResult.receipt.qualityGatePassed = qualityPassed;
            decisionResult.receipt.qualityScore = qualityScore;
            decisionResult.receipt.warnings = Array.from(new Set([...decisionResult.receipt.warnings, ...qualityWarnings]));

            pendingOptimizationReceipt = decisionResult.receipt;
          } else {
            if (config.enableUsageLearning && !hasExplicitTier) {
              activeTier = getAutoTunedTier(normalizedFilePath, this.usageTracker, tier);
              this.usageTracker.recordAccess(normalizedFilePath);
            } else if (config.gitAwareTiers && !hasExplicitTier) {
              activeTier = await getGitAwareTier(normalizedFilePath, activeWorkspaceRoot, tier);
            }

            if (!hasExplicitTier) {
              activeTier = adjustTierForModel(activeTier, config.activeModel || 'claude-3-5-sonnet') as any;
            }

            compressedContent = activeTier === 'normal' ? cachedNormal : activeTier === 'medium' ? cachedMedium : cachedAggressive;

            if (config.enableQualityGate !== false) {
              const gateResult = evaluateQualityGate(
                fileCode,
                compressedContent,
                taskProfile,
                activeTier,
                config.qualityGateMinRetention
              );

              qualityPassed = gateResult.passed;
              qualityScore = gateResult.score;
              if (gateResult.warnings.length > 0) qualityWarnings.push(...gateResult.warnings);

              if (!gateResult.passed && gateResult.fallbackTier && gateResult.fallbackTier !== activeTier) {
                activeTier = gateResult.fallbackTier as any;
                compressedContent =
                  activeTier === 'normal' ? cachedNormal : activeTier === 'medium' ? cachedMedium : cachedAggressive;
              }
            }

            if (contentBudget !== undefined && estimateTokens(compressedContent, normalizedFilePath) > contentBudget) {
              const { results } = await enforceBudget(
                [{ filePath: normalizedFilePath, code: fileCode }],
                this.engine,
                contentBudget,
                undefined,
                {
                  activeModel: config.activeModel,
                  enableQualityGate: config.enableQualityGate !== false,
                  taskProfile,
                  qualityGateMinRetention: qualityFloor,
                }
              );
              if (results.length > 0) {
                compressedContent = results[0].content;
                activeTier = results[0].tier;
              }
            }

            if (activeTier !== 'normal' && activeTier !== 'omitted') {
              compressedContent = this.retrieveCache.injectMarker(
                compressedContent,
                fileCode,
                normalizedFilePath,
                activeTier
              );
            }

            const rawTokensFallback = estimateTokens(fileCode, normalizedFilePath);
            const compTokensFallback = estimateTokens(compressedContent, normalizedFilePath);
            const optReceipt = createOptimizationReceipt({
              timestamp: new Date().toISOString(),
              taskType: taskProfile.taskType,
              model: config.activeModel || 'claude-3-5-sonnet',
              originalTokenEstimate: rawTokensFallback,
              finalTokenEstimate: compTokensFallback,
              compressionRatio: compTokensFallback > 0 ? parseFloat((rawTokensFallback / compTokensFallback).toFixed(2)) : 1.0,
              savingsPct: rawTokensFallback > 0 ? parseFloat((((rawTokensFallback - compTokensFallback) / rawTokensFallback) * 100).toFixed(2)) : 0,
              qualityGatePassed: qualityPassed,
              qualityScore,
              evidenceCompleteness: 1.0,
              itemsIncluded: 1,
              itemsSummarized: 0,
              itemsOmitted: 0,
              executionTimeMs: Math.round(optimizerDurationMs),
              warnings: qualityWarnings
            });
            pendingOptimizationReceipt = optReceipt;
          }

          // Final response-level budget pass: reserve headers, markers, and the
          // receipt footer, and guarantee the full emitted text respects the cap.
          const rawTokensForReceipt = estimateTokens(fileCode, normalizedFilePath);
          const relativeFilePath = toRelativePosix(activeWorkspaceRoot, normalizedFilePath);
          let finalContent = compressedContent;
          let finalTier = activeTier;
          let includeFooter = includeFooterByDefault;

          const buildReceiptFiles = (
            content: string,
            contentTier: typeof finalTier
          ): { included: FileReceiptEntry[]; omitted: string[] } => {
            if (contentTier === 'omitted') {
              return { included: [], omitted: [normalizedFilePath] };
            }
            const compTokenCount = estimateTokens(content, normalizedFilePath);
            return {
              included: [
                {
                  filePath: normalizedFilePath,
                  tier: contentTier,
                  rawTokens: rawTokensForReceipt,
                  compressedTokens: compTokenCount,
                  savingsPct:
                    rawTokensForReceipt > 0
                      ? parseFloat((((rawTokensForReceipt - compTokenCount) / rawTokensForReceipt) * 100).toFixed(2))
                      : 0,
                  hasRetrieveMarker: content.includes('[shanaxon:retrieve'),
                },
              ],
              omitted: [],
            };
          };

          const initialReceiptFiles = buildReceiptFiles(finalContent, finalTier);
          const contextReceipt = this.receiptGenerator.generate(
            'read_optimized_file',
            initialReceiptFiles.included,
            initialReceiptFiles.omitted,
            maxBudget ?? null
          );

          let renderedResponse = renderReceiptedResponse(
            finalContent,
            contextReceipt,
            this.receiptGenerator,
            maxBudget,
            includeFooter
          );

          const syncContextReceipt = () => {
            const files = buildReceiptFiles(finalContent, finalTier);
            contextReceipt.filesIncluded = files.included;
            contextReceipt.filesOmitted = files.omitted;
            contextReceipt.totalRawTokens = files.included.reduce((sum, f) => sum + f.rawTokens, 0);
            contextReceipt.totalCompressedTokens = files.included.reduce((sum, f) => sum + f.compressedTokens, 0);
            contextReceipt.totalSavingsPct =
              contextReceipt.totalRawTokens > 0
                ? parseFloat(
                    (
                      ((contextReceipt.totalRawTokens - contextReceipt.totalCompressedTokens) /
                        contextReceipt.totalRawTokens) *
                      100
                    ).toFixed(2)
                  )
                : 0;
          };

          if (maxBudget !== undefined && renderedResponse.totalTokens > maxBudget) {
            if (renderedResponse.footerIncluded) {
              includeFooter = false;
              renderedResponse = renderReceiptedResponse(
                finalContent,
                contextReceipt,
                this.receiptGenerator,
                maxBudget,
                false
              );
            }

            if (renderedResponse.totalTokens > maxBudget) {
              const omittedNotice = `[File "${relativeFilePath}" omitted to stay within token budget]`;
              finalTier = 'omitted';
              if (estimateTokens(omittedNotice) <= maxBudget) {
                finalContent = omittedNotice;
              } else if (estimateTokens('[omitted]') <= maxBudget) {
                finalContent = '[omitted]';
              } else {
                finalContent = '';
              }
              syncContextReceipt();
              renderedResponse = renderReceiptedResponse(
                finalContent,
                contextReceipt,
                this.receiptGenerator,
                maxBudget,
                false
              );
            }
          }

          compressedContent = finalContent;
          activeTier = finalTier;

          const finalRawTokens = estimateTokens(fileCode, normalizedFilePath);
          const finalCompTokens = estimateTokens(compressedContent, normalizedFilePath);
          if (pendingOptimizationReceipt) {
            pendingOptimizationReceipt.originalTokenEstimate = finalRawTokens;
            pendingOptimizationReceipt.finalTokenEstimate = finalCompTokens;
            pendingOptimizationReceipt.compressionRatio =
              finalCompTokens > 0 ? parseFloat((finalRawTokens / finalCompTokens).toFixed(2)) : 1.0;
            pendingOptimizationReceipt.savingsPct =
              finalRawTokens > 0
                ? parseFloat((((finalRawTokens - finalCompTokens) / finalRawTokens) * 100).toFixed(2))
                : 0;
            if (activeTier === 'omitted') {
              pendingOptimizationReceipt.itemsIncluded = 0;
              pendingOptimizationReceipt.itemsSummarized = 0;
              pendingOptimizationReceipt.itemsOmitted = 1;
              pendingOptimizationReceipt.warnings = Array.from(
                new Set([...pendingOptimizationReceipt.warnings, 'Response omitted or reduced to satisfy maxTokenBudget.'])
              );
            }
            this.persistReceiptAsync(pendingOptimizationReceipt);
          }

          await this.cache.flushToDisk();
          await this.retrieveCache.flushToDisk();
          try {
            await this.metricsCollector.logMetrics(
              normalizedFilePath,
              fileCode,
              compressedContent,
              activeTier,
              Math.round(optimizerDurationMs),
              config.telemetryRotationLimit
            );
          } catch {}

          // Write to session log so `shanaxon last` and `shanaxon verify` work.
          try {
            const retrieveHash = extractRetrieveHash(compressedContent);
            const relPath = path.relative(activeWorkspaceRoot, normalizedFilePath).replace(/\\/g, '/');
            appendSessionEntry(activeWorkspaceRoot, {
              filePath: normalizedFilePath,
              relativePath: relPath,
              tier: activeTier === 'omitted' ? 'omitted' : activeTier,
              originalTokens: finalRawTokens,
              compressedTokens: finalCompTokens,
              reductionPct: finalRawTokens > 0
                ? parseFloat((((finalRawTokens - finalCompTokens) / finalRawTokens) * 100).toFixed(1))
                : 0,
              qualityScore,
              qualityPassed,
              retrieveHash,
              timestamp: new Date().toISOString(),
            });
          } catch {}

          const zeroSavingsHint =
            finalTier === 'normal' && finalRawTokens > 0 && finalRawTokens >= finalCompTokens
              ? `\n\n[Shanaxon] normal tier is lossless and produced no token savings for this dense file. Use compressionTier "medium" only if omitting implementation details is acceptable; keep "normal" for edits.`
              : '';
          let responseText = renderedResponse.text;
          if (zeroSavingsHint) {
            const hintTokens = estimateTokens(zeroSavingsHint);
            if (maxBudget === undefined || renderedResponse.totalTokens + hintTokens <= maxBudget) {
              responseText += zeroSavingsHint;
            }
          }

          return {
            content: [{ type: 'text', text: responseText }],
          };
        }

        if (name === 'get_file_diff_context') {
          const rawPath = requireStringArg(args, 'filePath');
          const contextLines = optionalNonNegativeNumberArg(args, 'contextLines', 10);
          const { normalizedPath: normalizedFilePath, workspaceRoot: activeWorkspaceRoot } =
            await this.resolveAuthorizedPath(rawPath, true);

          const diffResult = await getFileDiffContext(normalizedFilePath, activeWorkspaceRoot, contextLines);
          return {
            content: [{ type: 'text', text: diffResult }],
          };
        }

        if (name === 'reindex_workspace') {
          const indexer = new WorkspaceIndexer(this.workspaceRoot);
          const matchedFiles = await indexer.indexWorkspace('.');
          // Force a rebuild so reindex_workspace always produces a fresh graph
          // and invalidates the cache for subsequent calls.
          ImportGraphCache.getInstance().invalidateAll();
          const importGraph = await this.buildImportGraph(this.workspaceRoot, matchedFiles, true);

          // Compress every file and warm the AST cache.
          for (const file of matchedFiles) {
            try {
              const code = await fs.readFile(file, 'utf-8');
              const normal = await this.engine.compress(code, file, 'normal');
              const medium = await this.engine.compress(code, file, 'medium');
              const aggressive = await this.engine.compress(code, file, 'aggressive');
              await this.cache.set(file, { normal, medium, aggressive }, code);
            } catch {}
          }
          await this.cache.flushToDisk();
          return {
            content: [{ type: 'text', text: `Pre-indexed ${matchedFiles.length} source files across workspaces.` }],
          };
        }

        if (name === 'get_token_savings_report') {
          // Session summary (simple honest banner).
          const sessionSummary = await this.metricsCollector.getSessionSummary();
          const sessionBanner = formatSessionSummaryText(sessionSummary);

          // Full dashboard (detailed per-file breakdown).
          let telemetryRecords: any[] = [];
          try {
            const ledgerPath = path.resolve(this.workspaceRoot, 'telemetry_ledger.json');
            const raw = await fs.readFile(ledgerPath, 'utf-8');
            telemetryRecords = JSON.parse(raw);
          } catch {}
          const dashboardText = renderDashboard(telemetryRecords);
          return {
            content: [{ type: 'text', text: sessionBanner + '\n' + dashboardText }],
          };
        }

        if (name === 'prune_chat_history') {
          const rawMessages = requireArrayArg(args, 'messages') as any[];
          for (const message of rawMessages) {
            if (
              !message ||
              typeof message !== 'object' ||
              typeof message.role !== 'string' ||
              typeof message.content !== 'string'
            ) {
              throw new McpError(
                ErrorCode.InvalidParams,
                'Invalid params: each "messages" entry requires string "role" and "content" fields.'
              );
            }
          }
          const maxTurns = Math.floor(optionalPositiveNumberArg(args, 'maxTurns', 5));
          const pruned = pruneHistory(rawMessages, maxTurns);
          return {
            content: [{ type: 'text', text: JSON.stringify(pruned, null, 2) }],
          };
        }

        // --- HANDLERS FOR NEW SHANAXON v2 TOOLS ---

        if (name === 'retrieve_original') {
          const hash = requireStringArg(args, 'hash');
          const entry = this.retrieveCache.retrieve(hash);
          if (!entry) {
            return {
              content: [{ type: 'text', text: `No cached uncompressed content found for retrieve hash "${hash}". It may have expired.` }],
              isError: true,
            };
          }
          return {
            content: [
              {
                type: 'text',
                text: `[Shanaxon CCR] Restored original uncompressed source for ${entry.filePath} (Tier was: ${entry.tier})\n\n${entry.original}`,
              },
            ],
          };
        }

        if (name === 'compress_output') {
          const rawContent = requireStringArg(args, 'content');
          const result = this.smartCrusher.crush(rawContent);
          const summary = `[SmartCrusher] Detected: ${result.contentType.toUpperCase()} | ${result.originalTokens} → ${result.crushedTokens} tokens (${result.savingsPct}% saved)`;
          return {
            content: [{ type: 'text', text: `${summary}\n\n${result.crushed}` }],
          };
        }

        if (name === 'stabilize_prompt') {
          const rawPrompt = requireStringArg(args, 'prompt');
          const result = this.cacheAligner.align(rawPrompt);
          const header = `[CacheAligner] Relocated ${result.dynamicCount} volatile variables. ${result.estimatedCacheSavings}`;
          const formatted = `${header}\n\n--- STABLE PREFIX (KV-Cacheable) ---\n${result.stablePrefix}\n\n--- DYNAMIC VARIABLE SUFFIX ---\n${result.dynamicSuffix}`;
          return {
            content: [{ type: 'text', text: formatted }],
          };
        }

        if (name === 'get_terse_system_prompt') {
          const level = (optionalEnumArg(args, 'level', VALID_TERSE_LEVELS) as any) || 'compact';
          const terse = getTersePrompt(level);
          return {
            content: [
              {
                type: 'text',
                text: `[TerseMode: ${terse.level.toUpperCase()}] ${terse.estimatedOutputReduction}\n\n${terse.systemInstruction}`,
              },
            ],
          };
        }

        if (name === 'compress_mcp_schemas') {
          const rawSchemas = requireStringArg(args, 'schemas');
          let parsed: any[];
          try {
            parsed = JSON.parse(rawSchemas);
          } catch {
            return {
              content: [{ type: 'text', text: 'Error: Input must be a valid JSON string representing an array of MCP tool definitions.' }],
              isError: true,
            };
          }

          const result = this.schemaCompressor.compress(parsed);
          const header = `[SchemaCompressor] ${result.toolCount} tools compressed | ${result.originalTokens} → ${result.compressedTokens} tokens (${result.savingsPct}% saved)`;
          return {
            content: [{ type: 'text', text: `${header}\n\n${result.compressed}` }],
          };
        }

        if (name === 'get_blast_radius') {
          const rawPath = requireStringArg(args, 'filePath');
          const maxHops = Math.floor(optionalPositiveNumberArg(args, 'maxHops', 3));
          const { normalizedPath: normalizedFilePath, workspaceRoot: activeWorkspaceRoot } =
            await this.resolveAuthorizedPath(rawPath, true);

          // Build a per-request graph via the cache (no shared mutable state).
          const indexer = new WorkspaceIndexer(activeWorkspaceRoot);
          const matchedFiles = await indexer.indexWorkspace('.');
          const importGraph = await this.buildImportGraph(activeWorkspaceRoot, matchedFiles);

          const report = importGraph.getBlastRadius(normalizedFilePath, maxHops);
          const lines: string[] = [];
          lines.push('==================================================');
          lines.push(`SHANAXON MULTI-HOP BLAST RADIUS ANALYSIS`);
          lines.push('==================================================');
          lines.push(`Target File          : ${toRelativePosix(activeWorkspaceRoot, report.targetFile)}`);
          lines.push(`Blast Radius Risk    : ${report.riskLevel.toUpperCase()}`);
          lines.push(`Total Affected Files : ${report.totalAffectedFiles}`);
          lines.push('--------------------------------------------------');
          lines.push('FORWARD DEPENDENCIES (Files imported by target):');

          if (report.forwardDeps.size === 0) {
            lines.push('  (None)');
          } else {
            for (const [hop, files] of report.forwardDeps.entries()) {
              lines.push(`  Hop ${hop}:`);
              for (const f of files) {
                lines.push(`    - ${toRelativePosix(activeWorkspaceRoot, f)}`);
              }
            }
          }

          lines.push('--------------------------------------------------');
          lines.push('REVERSE DEPENDENCIES (Files that import target):');

          if (report.reverseDeps.size === 0) {
            lines.push('  (None)');
          } else {
            for (const [hop, files] of report.reverseDeps.entries()) {
              lines.push(`  Hop ${hop}:`);
              for (const f of files) {
                lines.push(`    - ${toRelativePosix(activeWorkspaceRoot, f)}`);
              }
            }
          }
          lines.push('==================================================');

          return {
            content: [{ type: 'text', text: lines.join('\n') }],
          };
        }

        if (name === 'get_context_receipt') {
          const summary = this.receiptGenerator.formatSessionSummary();
          return {
            content: [{ type: 'text', text: summary }],
          };
        }

        // --- v6.1 CONTEXT INTELLIGENCE TOOL HANDLERS ---

        if (name === 'analyze_task') {
          const prompt = requireStringArg(args, 'prompt');
          const modelName = optionalStringArg(args, 'modelName') || config.activeModel;
          const taskProfile = classifyTask(prompt);
          const modelPolicy = getModelPolicy(modelName);

          const result = {
            taskProfile,
            modelPolicy,
            recommendedTier: adjustTierForModel(config.defaultTier, modelName)
          };
          return {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          };
        }

        if (name === 'store_critical_memory') {
          const category = requireEnumArg(args, 'category', VALID_MEMORY_CATEGORIES) as any;
          const title = requireStringArg(args, 'title');
          const content = requireStringArg(args, 'content');
          const priority = ((optionalEnumArg(args, 'priority', VALID_PRIORITIES) as any) || 'medium');
          const rawTags = args?.tags;
          if (rawTags !== undefined && rawTags !== null) {
            if (!Array.isArray(rawTags) || !rawTags.every((tag: any) => typeof tag === 'string')) {
              throw new McpError(
                ErrorCode.InvalidParams,
                'Invalid params: "tags" must be an array of strings.'
              );
            }
          }
          const tags = Array.isArray(rawTags) ? rawTags.slice() : [];

          const stored = await storeMemory(
            { category, title, content, priority, tags },
            this.workspaceRoot
          );
          return {
            content: [{ type: 'text', text: `Successfully stored critical memory [${stored.id}]: "${stored.title}" (${stored.category.toUpperCase()})` }],
          };
        }

        if (name === 'recall_critical_memory') {
          const query = requireStringArg(args, 'query');
          const category = optionalEnumArg(args, 'category', VALID_MEMORY_CATEGORIES) as any;
          const limit = Math.floor(optionalPositiveNumberArg(args, 'limit', 10));

          const memories = await recallMemory(query, this.workspaceRoot, { category, limit });
          return {
            content: [{ type: 'text', text: JSON.stringify(memories, null, 2) }],
          };
        }

        if (name === 'list_critical_memory') {
          const category = optionalEnumArg(args, 'category', VALID_MEMORY_CATEGORIES) as any;
          const memories = await listMemory(this.workspaceRoot, category);
          return {
            content: [{ type: 'text', text: JSON.stringify(memories, null, 2) }],
          };
        }

        if (name === 'delete_critical_memory') {
          const id = requireStringArg(args, 'id');
          const success = await deleteMemory(id, this.workspaceRoot);
          if (!success) {
            return {
              content: [{ type: 'text', text: `Memory entry with ID "${id}" not found.` }],
              isError: true,
            };
          }
          return {
            content: [{ type: 'text', text: `Successfully deleted critical memory entry "${id}".` }],
          };
        }

        if (name === 'equalize_context') {
          const prompt = requireStringArg(args, 'prompt');
          const taskProfile = classifyTask(prompt);
          const equalized = await equalizeContext(prompt, this.workspaceRoot, taskProfile);
          return {
            content: [{ type: 'text', text: equalized.enrichedPrompt }],
          };
        }

        if (name === 'detect_agent_failure') {
          const rawHistory = requireArrayArg(args, 'history') as any[];
          const actions = detectAgentFailure(rawHistory);
          return {
            content: [{ type: 'text', text: JSON.stringify(actions, null, 2) }],
          };
        }

        if (name === 'run_benchmark') {
          const report = await runBenchmarkSuite(this.workspaceRoot);
          return {
            content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
          };
        }

        if (name === 'get_optimization_receipt') {
          const receipt = getLastOptimizationReceipt();
          if (!receipt) {
            return {
              content: [{ type: 'text', text: 'No optimization receipt generated in current session yet.' }],
            };
          }
          return {
            content: [{ type: 'text', text: JSON.stringify(receipt, null, 2) }],
          };
        }

        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
      } catch (error) {
        if (error instanceof McpError) throw error;
        return {
          content: [{ type: 'text', text: `Internal Engine Error: ${(error as Error).message}` }],
          isError: true,
        };
      }
    });
  }

  private async runIntelligencePipeline(
    activePrompt: string | undefined,
    fileInputs: { filePath: string; code: string }[],
    config: WorkspaceConfig,
    importanceMap: Map<string, any>,
    activeWorkspaceRoot: string
  ): Promise<{
    taskProfile: TaskProfile | null;
    dispositionMap: Map<string, ContextItemDisposition>;
    adjustedTier: CompressionTier;
    equalizedPrompt?: string;
  }> {
    if (!activePrompt || activePrompt.trim().length === 0 || config.enableIntelligencePipeline === false) {
      return {
        taskProfile: null,
        dispositionMap: new Map(),
        adjustedTier: config.defaultTier,
      };
    }

    // 1. Task Understanding
    const taskProfile = classifyTask(activePrompt);

    // 2. Model Policy Tier Adjustment
    const modelName = config.activeModel || 'claude-3-5-sonnet';
    const adjustedTier = adjustTierForModel(config.defaultTier, modelName);

    // 3. Recall Critical Memories
    const memories = await recallMemory(activePrompt, activeWorkspaceRoot, { limit: 5 });

    // 4. Score Context Importance
    const rawItems: RawContextInput[] = fileInputs.map((f) => {
      const abs = path.resolve(f.filePath);
      const scoreObj = importanceMap.get(abs);
      const graphScore = scoreObj ? scoreObj.score : 0.5;
      return {
        id: f.filePath,
        category: 'code',
        sourcePath: f.filePath,
        rawContent: f.code,
        graphScore,
      };
    });

    const centralityRecord: Record<string, number> = {};
    for (const [key, val] of importanceMap.entries()) {
      centralityRecord[key] = typeof val === 'object' && val !== null && 'score' in val ? val.score : 0.5;
    }

    const importanceResult = scoreContextImportance(
      activePrompt,
      rawItems,
      taskProfile,
      centralityRecord,
      memories
    );

    const dispositionMap = new Map<string, ContextItemDisposition>();
    for (const item of importanceResult.items) {
      if (item.sourcePath) {
        dispositionMap.set(path.resolve(item.sourcePath), item.disposition);
      }
    }

    // 5. Capability Equalization
    let equalizedPrompt: string | undefined = undefined;
    if (config.enableCapabilityEqualization !== false) {
      const equalized = await equalizeContext(activePrompt, activeWorkspaceRoot, taskProfile);
      equalizedPrompt = equalized.enrichedPrompt;
    }

    return {
      taskProfile,
      dispositionMap,
      adjustedTier,
      equalizedPrompt,
    };
  }

  private async fetchRepositoryMap(
    dirPath: string,
    tier: 'normal' | 'medium' | 'aggressive',
    maxTokenBudget?: number,
    hasExplicitTier = false,
    activeWorkspaceRoot = process.cwd(),
    semanticQuery?: string,
    activePrompt?: string
  ): Promise<string> {
    const config = getConfig();
    const includeFooterByDefault = true;
    // Conservative reserve for the map header and framing lines before
    // allocating a content budget to files. The receipt footer is best-effort
    // and the final response fit pass drops it before omitting files.
    const mapWrapperReserveTokens = maxTokenBudget !== undefined ? 48 : 0;
    const indexer = new WorkspaceIndexer(activeWorkspaceRoot);
    const matchedFiles = await indexer.indexWorkspace(dirPath);

    // Read all file contents first so we can pass them to buildImportGraph.
    const fileInputs: { filePath: string; code: string }[] = [];
    for (const filePath of matchedFiles) {
      try {
        const code = await fs.readFile(filePath, 'utf-8');
        fileInputs.push({ filePath, code });
      } catch {}
    }

    // Per-request scoped import graph via cache.
    const importGraph = await this.buildImportGraph(activeWorkspaceRoot, matchedFiles);

    let orderedInputs = fileInputs;

    if (semanticQuery) {
      const embeddingRanker = await this.getEmbeddingRanker();
      // Index all files for semantic search
      for (const f of fileInputs) {
        await embeddingRanker.indexFile(f.filePath, f.code);
      }
      // Get semantic ranking from embedding ranker
      const semHits = await embeddingRanker.rankFiles(semanticQuery, fileInputs.length);
      // Build file contents map for BM25
      const fileContentsMap = new Map<string, string>();
      for (const f of fileInputs) {
        fileContentsMap.set(f.filePath, f.code);
      }
      // Merge semantic + BM25 using hybridRanker
      const hybridHits = this.hybridRanker.mergeHybridScores(semHits, fileContentsMap, semanticQuery);

      const rankedPaths = hybridHits.map((h) => h.filePath);
      orderedInputs = fileInputs.slice().sort((a, b) => {
        const idxA = rankedPaths.indexOf(a.filePath);
        const idxB = rankedPaths.indexOf(b.filePath);
        return (idxA === -1 ? 9999 : idxA) - (idxB === -1 ? 9999 : idxB);
      });
    }

    const queryAdaptivePins: string[] = [];
    if (activePrompt) {
      const routed = routePrompt(
        activePrompt,
        fileInputs.map((f) => ({ filePath: f.filePath, signatures: f.code, rawCode: f.code })),
        (fp) => {
          const abs = path.resolve(fp);
          const outEdges = importGraph.getOutEdgesMap().get(abs);
          return outEdges ? Array.from(outEdges) : [];
        }
      );
      for (const item of routed) {
        if (item.swapped) {
          queryAdaptivePins.push(path.resolve(item.filePath));
        }
      }
    }

    const importanceMap = this.importanceScorer.calculatePageRank(importGraph);

    // v6.1 Context Intelligence Pipeline Execution
    const intel = await this.runIntelligencePipeline(
      activePrompt,
      fileInputs,
      config,
      importanceMap,
      activeWorkspaceRoot
    );

    const isFilePinned = (absFile: string) => {
      const isStaticPin = isPinned(absFile, config.alwaysInclude || [], activeWorkspaceRoot);
      const isAdaptivePin = queryAdaptivePins.includes(path.resolve(absFile));
      return isStaticPin || isAdaptivePin;
    };

    const pinnedInputs = orderedInputs.filter((f) => isFilePinned(f.filePath));
    const regularInputs = orderedInputs.filter((f) => !isFilePinned(f.filePath));

    const finalResults: { filePath: string; content: string; tier: string }[] = [];
    const qualityFloor = config.economics?.qualityFloor ?? config.qualityGateMinRetention ?? 0.80;
    const effectiveTaskProfile: TaskProfile = intel.taskProfile || {
      taskType: 'unknown',
      complexityScore: 0.5,
      confidence: 0.5,
      detectedKeywords: [],
      recommendedBudgetMultiplier: 1.0,
      minRetentionThreshold: qualityFloor,
      reasoning: 'Default fallback task profile',
    };

    const importanceScoresMap = new Map<string, number>();
    for (const f of fileInputs) {
      const imp = importanceMap.get(path.resolve(f.filePath));
      if (imp !== undefined) {
        importanceScoresMap.set(f.filePath, imp.score);
        importanceScoresMap.set(path.resolve(f.filePath), imp.score);
      }
    }

    let compressionDurationMs = 0;
    const perFileQualityResults: QualityGateResult[] = [];

    let pinnedTokensTotal = 0;
    for (const input of pinnedInputs) {
      let content = await this.cache.get(input.filePath, 'normal', input.code);
      if (!content) {
        const t0 = performance.now();
        content = await this.engine.compress(input.code, input.filePath, 'normal');
        compressionDurationMs += Math.max(0, performance.now() - t0);
      }
      pinnedTokensTotal += estimateTokens(content, input.filePath);
      finalResults.push({
        filePath: input.filePath,
        content,
        tier: 'normal',
      });
    }

    const remainingBudget =
      maxTokenBudget !== undefined
        ? Math.max(0, maxTokenBudget - pinnedTokensTotal - mapWrapperReserveTokens)
        : undefined;

    if (remainingBudget !== undefined) {
      const initialTiers = new Map<string, CompressionTier>();
      for (const input of regularInputs) {
        const disp = intel.dispositionMap.get(path.resolve(input.filePath));
        if (disp === 'must_include') initialTiers.set(input.filePath, 'normal');
        else if (disp === 'summarize') initialTiers.set(input.filePath, 'medium');
        else if (disp === 'omit') initialTiers.set(input.filePath, 'omitted');
      }

      const t0 = performance.now();
      const { results } = await enforceBudget(regularInputs, this.engine, remainingBudget, importanceScoresMap, {
        activeModel: config.activeModel,
        enableQualityGate: config.enableQualityGate !== false,
        taskProfile: effectiveTaskProfile,
        qualityGateMinRetention: qualityFloor,
        initialTiers,
      });
      compressionDurationMs += Math.max(0, performance.now() - t0);

      results.forEach((r) => {
        finalResults.push({
          filePath: r.filePath,
          content: r.content,
          tier: r.tier,
        });
        if (r.tier !== 'omitted' && config.enableQualityGate !== false) {
          const rawCode = regularInputs.find((f) => f.filePath === r.filePath)?.code || '';
          perFileQualityResults.push(
            evaluateQualityGate(rawCode, r.content, effectiveTaskProfile, r.tier, qualityFloor)
          );
        }
      });
    } else {
      for (const input of regularInputs) {
        let activeTier = tier;
        const absPath = path.resolve(input.filePath);
        const pageRankTier = importanceMap.get(absPath)?.recommendedTier;
        const disposition = intel.dispositionMap.get(absPath);

        if (disposition === 'must_include') {
          activeTier = 'normal';
        } else if (disposition === 'summarize') {
          activeTier = 'medium';
        } else if (disposition === 'omit') {
          finalResults.push({
            filePath: input.filePath,
            content: '[Omitted by Shanaxon Context Intelligence Engine]',
            tier: 'omitted',
          });
          continue;
        } else if (config.enableUsageLearning && !hasExplicitTier) {
          activeTier = getAutoTunedTier(input.filePath, this.usageTracker, pageRankTier || tier);
        } else if (config.gitAwareTiers && !hasExplicitTier) {
          activeTier = await getGitAwareTier(input.filePath, activeWorkspaceRoot, pageRankTier || tier);
        } else if (pageRankTier && !hasExplicitTier) {
          activeTier = pageRankTier;
        }

        // Apply Model Policy Tier Cap
        if (!hasExplicitTier) {
          activeTier = adjustTierForModel(activeTier, config.activeModel || 'claude-3-5-sonnet') as any;
        }

        let content = await this.cache.get(input.filePath, activeTier, input.code);
        if (!content) {
          const t0 = performance.now();
          const normal = await this.engine.compress(input.code, input.filePath, 'normal');
          const medium = await this.engine.compress(input.code, input.filePath, 'medium');
          const aggressive = await this.engine.compress(input.code, input.filePath, 'aggressive');
          compressionDurationMs += Math.max(0, performance.now() - t0);
          await this.cache.set(input.filePath, { normal, medium, aggressive }, input.code);
          content = activeTier === 'normal' ? normal : activeTier === 'medium' ? medium : aggressive;
        }

        // Apply Quality Gate per file
        if (config.enableQualityGate !== false) {
          const qg = evaluateQualityGate(
            input.code,
            content,
            effectiveTaskProfile,
            activeTier,
            qualityFloor
          );
          if (!qg.passed && qg.fallbackTier && qg.fallbackTier !== activeTier) {
            activeTier = qg.fallbackTier as any;
            let safer = await this.cache.get(input.filePath, activeTier, input.code);
            if (!safer) {
              const t0 = performance.now();
              safer = await this.engine.compress(input.code, input.filePath, activeTier);
              compressionDurationMs += Math.max(0, performance.now() - t0);
            }
            content = safer;
            perFileQualityResults.push(
              evaluateQualityGate(input.code, content, effectiveTaskProfile, activeTier, qualityFloor)
            );
          } else {
            perFileQualityResults.push(qg);
          }
        }

        finalResults.push({
          filePath: input.filePath,
          content,
          tier: activeTier,
        });
      }
    }

    await this.cache.flushToDisk();

    const formatMapBody = (entries: { filePath: string; content: string; tier: string }[]): string => {
      const lines: string[] = [];
      lines.push(`Directory Structure Map for: ${toRelativePosix(activeWorkspaceRoot, dirPath)}`);
      lines.push(`Requested Tier: ${tier}`);
      if (maxTokenBudget) {
        lines.push(`Max Token Budget: ${maxTokenBudget}`);
      }
      if (semanticQuery) {
        lines.push(`Semantic Filter: "${semanticQuery}"`);
      }
      lines.push('==================================================');

      for (const res of entries) {
        const relPath = toRelativePosix(activeWorkspaceRoot, res.filePath);
        lines.push(`\nFile: ${relPath} (Allocated Tier: ${res.tier})`);
        lines.push('--------------------------------------------------');
        lines.push(res.content);
        lines.push('--------------------------------------------------');
      }
      return lines.join('\n');
    };

    const baselineEntries = orderedInputs.map((f) => ({
      filePath: f.filePath,
      content: f.code,
      tier: 'normal',
    }));
    const baselineMapText = formatMapBody(baselineEntries);
    const optimizedMapText = formatMapBody(finalResults);

    let effectiveResults = finalResults;
    const preEconIncludedCount = finalResults.filter((r) => r.tier === 'normal').length;
    const preEconSummarizedCount = finalResults.filter((r) => r.tier === 'medium' || r.tier === 'aggressive').length;
    const preEconOmittedCount = finalResults.filter((r) => r.tier === 'omitted').length;

    let pendingEconReceipt: OptimizationReceipt | null = null;
    const pendingFallbackWarnings: string[] = intel.taskProfile ? [intel.taskProfile.reasoning] : [];

    if (config.economics?.enabled !== false) {
      const hasAggressive = finalResults.some((r) => r.tier === 'aggressive');
      const hasMedium = finalResults.some((r) => r.tier === 'medium');
      const aggregateTier: OptimizableTier = hasAggressive ? 'aggressive' : hasMedium ? 'medium' : 'normal';

      const avg = (vals: number[]) => (vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 1.0);
      const aggregateQuality: QualityGateResult | undefined =
        perFileQualityResults.length > 0
          ? {
              passed: perFileQualityResults.every((q) => q.passed),
              score: Number(avg(perFileQualityResults.map((q) => q.score)).toFixed(4)),
              retentionPct: Number((avg(perFileQualityResults.map((q) => q.score)) * 100).toFixed(1)),
              warnings: perFileQualityResults.flatMap((q) => q.warnings),
              reason: 'Aggregated per-file map quality evaluation',
              signals: {
                symbolScore: Number(avg(perFileQualityResults.map((q) => q.signals?.symbolScore ?? 1.0)).toFixed(4)),
                dependencyScore: Number(avg(perFileQualityResults.map((q) => q.signals?.dependencyScore ?? 1.0)).toFixed(4)),
                signatureScore: Number(avg(perFileQualityResults.map((q) => q.signals?.signatureScore ?? 1.0)).toFixed(4)),
                constraintCommentScore: Number(
                  avg(perFileQualityResults.map((q) => q.signals?.constraintCommentScore ?? 1.0)).toFixed(4)
                ),
                apiRetentionScore: Number(
                  avg(
                    perFileQualityResults.map(
                      (q) => q.signals?.apiRetentionScore ?? q.signals?.symbolScore ?? 1.0
                    )
                  ).toFixed(4)
                ),
              },
            }
          : undefined;

      const econDecision = evaluateEconomicDecision({
        workspaceRoot: activeWorkspaceRoot,
        config,
        activeModel: config.activeModel,
        baselineText: baselineMapText,
        candidateOutputs: { [aggregateTier]: optimizedMapText },
        qualityScores: aggregateQuality ? { [aggregateTier]: aggregateQuality } : undefined,
        taskProfile: effectiveTaskProfile,
        optimizerDurationMs: compressionDurationMs,
        itemsIncluded: preEconIncludedCount,
        itemsSummarized: preEconSummarizedCount,
        itemsOmitted: preEconOmittedCount,
      });

      if (econDecision.decision !== 'OPTIMIZE') {
        // FALLBACK_BASELINE: serve uncompressed baseline map only when it can
        // fit the hard response budget; otherwise retain the budget-enforced
        // compressed results.
        const baselineFits =
          maxTokenBudget === undefined || estimateTokens(baselineMapText) <= maxTokenBudget;
        if (baselineFits) {
          effectiveResults = baselineEntries;
        }
      }

      pendingEconReceipt = econDecision.receipt;
    }

    // Inject CCR markers into every emitted non-normal file, independent of the
    // economics gate, so compressed map content is always reversible.
    for (const res of effectiveResults) {
      if (
        res.tier !== 'normal' &&
        res.tier !== 'omitted' &&
        !res.content.includes('[shanaxon:retrieve')
      ) {
        const origCode = fileInputs.find((f) => f.filePath === res.filePath)?.code || '';
        res.content = this.retrieveCache.injectMarker(res.content, origCode, res.filePath, res.tier);
      }
    }

    const computeIncludedTokens = () =>
      effectiveResults
        .filter((r) => r.tier !== 'omitted')
        .reduce((sum, r) => sum + estimateTokens(r.content, r.filePath), 0);

    const buildReceiptEntries = (): { included: FileReceiptEntry[]; omitted: string[] } => ({
      included: effectiveResults
        .filter((r) => r.tier !== 'omitted')
        .map((r) => {
          const rawCode = fileInputs.find((f) => f.filePath === r.filePath)?.code || '';
          const rawTok = estimateTokens(rawCode, r.filePath);
          const compTok = estimateTokens(r.content, r.filePath);
          return {
            filePath: r.filePath,
            tier: r.tier,
            rawTokens: rawTok,
            compressedTokens: compTok,
            savingsPct: rawTok > 0 ? parseFloat((((rawTok - compTok) / rawTok) * 100).toFixed(2)) : 0,
            hasRetrieveMarker: r.content.includes('[shanaxon:retrieve'),
          };
        }),
      omitted: effectiveResults.filter((r) => r.tier === 'omitted').map((r) => r.filePath),
    });

    const initialReceiptEntries = buildReceiptEntries();
    const receipt = this.receiptGenerator.generate(
      'fetch_optimized_repository_map',
      initialReceiptEntries.included,
      initialReceiptEntries.omitted,
      maxTokenBudget ?? null
    );

    const syncMapContextReceipt = () => {
      const entries = buildReceiptEntries();
      receipt.filesIncluded = entries.included;
      receipt.filesOmitted = entries.omitted;
      receipt.totalRawTokens = entries.included.reduce((sum, f) => sum + f.rawTokens, 0);
      receipt.totalCompressedTokens = entries.included.reduce((sum, f) => sum + f.compressedTokens, 0);
      receipt.totalSavingsPct =
        receipt.totalRawTokens > 0
          ? parseFloat(
              (
                ((receipt.totalRawTokens - receipt.totalCompressedTokens) / receipt.totalRawTokens) *
                100
              ).toFixed(2)
            )
          : 0;
    };

    // Build the complete response (map body + footer) and enforce maxTokenBudget
    // against the emitted response tokens, including headers, blocks, markers,
    // omitted summaries, and the receipt footer.
    let includeMapFooter = includeFooterByDefault;
    let renderedResponse: { text: string; totalTokens: number; footerIncluded: boolean };

    if (maxTokenBudget === undefined) {
      const formattedMapBody = formatMapBody(effectiveResults);
      renderedResponse = renderReceiptedResponse(
        formattedMapBody,
        receipt,
        this.receiptGenerator,
        undefined,
        includeMapFooter
      );
    } else {
      const formatMapHeader = (): string => {
        const lines: string[] = [];
        lines.push(`Directory Structure Map for: ${toRelativePosix(activeWorkspaceRoot, dirPath)}`);
        lines.push(`Requested Tier: ${tier}`);
        lines.push(`Max Token Budget: ${maxTokenBudget}`);
        if (semanticQuery) {
          lines.push(`Semantic Filter: "${semanticQuery}"`);
        }
        lines.push('==================================================');
        return lines.join('\n');
      };
      const formatIncludedBlock = (res: { filePath: string; content: string; tier: string }): string =>
        `\nFile: ${toRelativePosix(activeWorkspaceRoot, res.filePath)} (Allocated Tier: ${res.tier})\n${res.content}`;
      const formatOmittedSummary = (
        entries: { filePath: string }[],
        mode: 'full' | 'hint' | 'compact'
      ): string => {
        if (entries.length === 0) return '';
        if (mode === 'full') {
          return `\n[Omitted: ${entries.map((entry) => toRelativePosix(activeWorkspaceRoot, entry.filePath)).join(', ')}]`;
        }
        if (mode === 'hint') {
          return `\n[${entries.length} file(s) omitted - narrow directoryPath or raise maxTokenBudget; reuse this map instead of repeating it]`;
        }
        return `\n[${entries.length} file(s) omitted]`;
      };

      const header = formatMapHeader();
      if (estimateTokens(header) > maxTokenBudget) {
        // Even the header cannot fit: emit the smallest valid response instead
        // of malformed truncation.
        for (const res of effectiveResults) {
          res.tier = 'omitted';
          res.content = '[omitted]';
        }
        syncMapContextReceipt();
        const minimumBody = estimateTokens('[omitted]') <= maxTokenBudget ? '[omitted]' : '';
        renderedResponse = renderReceiptedResponse(
          minimumBody,
          receipt,
          this.receiptGenerator,
          maxTokenBudget,
          false
        );
      } else {
        // Preserve the header, then greedily include complete compressed file
        // blocks that fit. Remaining files are summarized compactly so tight
        // budgets still produce useful, honest output rather than `[omitted]`.
        let body = header;
        const included: typeof effectiveResults = [];

        for (const res of effectiveResults) {
          if (res.tier === 'omitted') continue;
          const candidateBody = `${body}${formatIncludedBlock(res)}`;
          if (estimateTokens(candidateBody) <= maxTokenBudget) {
            body = candidateBody;
            included.push(res);
          }
        }

        const omittedEntries: typeof effectiveResults = [];
        for (const res of effectiveResults) {
          if (!included.includes(res)) {
            res.tier = 'omitted';
            res.content = '[omitted]';
            omittedEntries.push(res);
          }
        }

        if (omittedEntries.length > 0) {
          const fullSummary = formatOmittedSummary(omittedEntries, 'full');
          if (estimateTokens(body + fullSummary) <= maxTokenBudget) {
            body += fullSummary;
          } else {
            const hintSummary = formatOmittedSummary(omittedEntries, 'hint');
            if (estimateTokens(body + hintSummary) <= maxTokenBudget) {
              body += hintSummary;
            } else {
              const compactSummary = formatOmittedSummary(omittedEntries, 'compact');
              if (estimateTokens(body + compactSummary) <= maxTokenBudget) {
                body += compactSummary;
              }
            }
          }
        }

        syncMapContextReceipt();

        // Footer stays best-effort; drop it before dropping file context.
        const withFooter = renderReceiptedResponse(
          body,
          receipt,
          this.receiptGenerator,
          maxTokenBudget,
          includeMapFooter
        );
        if (withFooter.totalTokens <= maxTokenBudget) {
          renderedResponse = withFooter;
        } else {
          renderedResponse = renderReceiptedResponse(
            body,
            receipt,
            this.receiptGenerator,
            maxTokenBudget,
            false
          );
        }

        // Last-resort minimal response when framing still cannot fit.
        if (renderedResponse.totalTokens > maxTokenBudget) {
          for (const res of effectiveResults) {
            res.tier = 'omitted';
            res.content = '[omitted]';
          }
          syncMapContextReceipt();
          const minimumBody = estimateTokens('[omitted]') <= maxTokenBudget ? '[omitted]' : '';
          renderedResponse = renderReceiptedResponse(
            minimumBody,
            receipt,
            this.receiptGenerator,
            maxTokenBudget,
            false
          );
        }
      }
    }

    const includedCount = effectiveResults.filter((r) => r.tier === 'normal').length;
    const summarizedCount = effectiveResults.filter((r) => r.tier === 'medium' || r.tier === 'aggressive').length;
    const omittedCount = effectiveResults.filter((r) => r.tier === 'omitted').length;

    const finalRawTotalTokens = fileInputs.reduce((sum, f) => sum + estimateTokens(f.code, f.filePath), 0);
    const finalTotalTokens = computeIncludedTokens();

    if (pendingEconReceipt) {
      pendingEconReceipt.originalTokenEstimate = finalRawTotalTokens;
      pendingEconReceipt.finalTokenEstimate = finalTotalTokens;
      pendingEconReceipt.compressionRatio =
        finalTotalTokens > 0 ? parseFloat((finalRawTotalTokens / finalTotalTokens).toFixed(2)) : 1.0;
      pendingEconReceipt.savingsPct =
        finalRawTotalTokens > 0
          ? parseFloat((((finalRawTotalTokens - finalTotalTokens) / finalRawTotalTokens) * 100).toFixed(2))
          : 0;
      pendingEconReceipt.itemsIncluded = includedCount;
      pendingEconReceipt.itemsSummarized = summarizedCount;
      pendingEconReceipt.itemsOmitted = omittedCount;
      if (omittedCount > 0 && maxTokenBudget !== undefined) {
        pendingEconReceipt.warnings = Array.from(
          new Set([...pendingEconReceipt.warnings, 'One or more files were omitted or footer was dropped to satisfy maxTokenBudget.'])
        );
      }
      this.persistReceiptAsync(pendingEconReceipt);
    } else {
      const optReceipt = createOptimizationReceipt({
        timestamp: new Date().toISOString(),
        taskType: effectiveTaskProfile.taskType,
        model: config.activeModel || 'claude-3-5-sonnet',
        originalTokenEstimate: finalRawTotalTokens,
        finalTokenEstimate: finalTotalTokens,
        compressionRatio: finalTotalTokens > 0 ? parseFloat((finalRawTotalTokens / finalTotalTokens).toFixed(2)) : 1.0,
        savingsPct:
          finalRawTotalTokens > 0
            ? parseFloat((((finalRawTotalTokens - finalTotalTokens) / finalRawTotalTokens) * 100).toFixed(2))
            : 0,
        qualityGatePassed: true,
        qualityScore: 1.0,
        evidenceCompleteness: 1.0,
        itemsIncluded: includedCount,
        itemsSummarized: summarizedCount,
        itemsOmitted: omittedCount,
        executionTimeMs: Math.round(compressionDurationMs),
        warnings: pendingFallbackWarnings
      });
      this.persistReceiptAsync(optReceipt);
    }

    await this.retrieveCache.flushToDisk();

    for (const res of effectiveResults) {
      if (res.tier !== 'omitted') {
        const inputCode = fileInputs.find((f) => f.filePath === res.filePath)?.code || '';
        try {
          await this.metricsCollector.logMetrics(
            res.filePath,
            inputCode,
            res.content,
            res.tier,
            Math.round(compressionDurationMs),
            config.telemetryRotationLimit
          );
        } catch {}
      }
    }

    return renderedResponse.text;
  }
}

function hasExplicitArg(args: Record<string, any> | undefined, argName: string): boolean {
  if (!args) return false;
  return (
    Object.prototype.hasOwnProperty.call(args, argName) &&
    args[argName] !== undefined &&
    args[argName] !== null &&
    args[argName] !== ''
  );
}

const VALID_TIERS = ['normal', 'medium', 'aggressive'] as const;
const VALID_MEMORY_CATEGORIES = ['decision', 'constraint', 'dependency', 'architecture', 'gotcha'] as const;
const VALID_PRIORITIES = ['high', 'medium', 'low'] as const;
const VALID_TERSE_LEVELS = ['minimal', 'compact', 'standard'] as const;

function requireStringArg(args: Record<string, any> | undefined, argName: string): string {
  const value = args?.[argName];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Invalid params: "${argName}" must be a non-empty string.`
    );
  }
  return value;
}

function optionalStringArg(args: Record<string, any> | undefined, argName: string): string | undefined {
  const value = args?.[argName];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new McpError(ErrorCode.InvalidParams, `Invalid params: "${argName}" must be a string.`);
  }
  return value.trim().length > 0 ? value : undefined;
}

function requireArrayArg(args: Record<string, any> | undefined, argName: string): any[] {
  const value = args?.[argName];
  if (!Array.isArray(value)) {
    throw new McpError(ErrorCode.InvalidParams, `Invalid params: "${argName}" must be an array.`);
  }
  return value;
}

function requireEnumArg(
  args: Record<string, any> | undefined,
  argName: string,
  allowed: readonly string[]
): string {
  const value = args?.[argName];
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Invalid params: "${argName}" must be one of: ${allowed.join(', ')}.`
    );
  }
  return value;
}

function optionalEnumArg(
  args: Record<string, any> | undefined,
  argName: string,
  allowed: readonly string[]
): string | undefined {
  const value = args?.[argName];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Invalid params: "${argName}" must be one of: ${allowed.join(', ')}.`
    );
  }
  return value;
}

function optionalPositiveNumberArg(
  args: Record<string, any> | undefined,
  argName: string,
  fallback: number
): number {
  const value = args?.[argName];
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Invalid params: "${argName}" must be a positive number.`
    );
  }
  return parsed;
}

function optionalNonNegativeNumberArg(
  args: Record<string, any> | undefined,
  argName: string,
  fallback: number
): number {
  const value = args?.[argName];
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Invalid params: "${argName}" must be a non-negative number.`
    );
  }
  return parsed;
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, '/');
}

function toRelativePosix(root: string, targetPath: string): string {
  const relative = path.relative(root, targetPath);
  if (!relative) return '.';
  return toPosixPath(relative);
}
