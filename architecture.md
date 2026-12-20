# System Architecture & Technical Design

## Project Name: Shanaxon — Open-Source Local Context Optimization Layer
## Version: 6.1.1
## Transport: MCP stdio JSON-RPC

---

## 1. Purpose & Scope

Shanaxon is a local Model Context Protocol (MCP) server and CLI toolkit placed between AI coding agents and a local workspace. It reduces redundant context sent to an agent by combining:

- Tree-Sitter WASM AST compression across `normal`, `medium`, and `aggressive` tiers;
- PageRank/importance-aware file selection and token-budget enforcement;
- Reversible compress-cache-retrieve (CCR) markers for exact source recovery;
- Context-intelligence tooling (task classification, model tier caps, critical memory, capability equalization, failure detection);
- A deterministic quality gate and a preflight/Pareto/economic decision pipeline;
- Persistent caching, telemetry, and optimization receipts stored locally.

It does **not** call external LLM APIs for compression, quality evaluation, or validation by default. Optional live-provider validation runs only when the user explicitly configures an API key.

---

## 2. Technology Stack

| Area | Implementation |
|---|---|
| Runtime | Node.js >= 18, TypeScript 5.x |
| MCP layer | `@modelcontextprotocol/sdk` over `stdio` transport |
| AST parsing | `web-tree-sitter` + `tree-sitter-wasms` (WASM grammars, regex fallback) |
| Ignore matching | `ignore` |
| Semantic ranking | BM25 by default; optional local ONNX embeddings via lazy-loaded `@xenova/transformers` when installed, otherwise falls back to lexical ranking |
| Persistence | Local JSON files under `.shanaxon/` plus workspace telemetry/ledger files |
| Configuration | `.shanaxon.json` plus `SHANAXON_*` environment overrides |
| CLI wizard | `shanaxon init`, `shanaxon export`, `shanaxon benchmark`, `shanaxon dashboard` |

Installation does not require native C++/Python builds; Tree-Sitter grammars run in WASM.

---

## 3. High-Level Components

```
┌─────────────────────────────────────────────────────────────┐
│                     MCP Clients / Agents                    │
│        (Claude Desktop/Code, Gemini CLI, OpenCode, etc.)    │
└───────────────────────────┬─────────────────────────────────┘
                            │ stdio JSON-RPC
┌───────────────────────────▼─────────────────────────────────┐
│                 src/server.ts — McpCompressionServer         │
│         Registers 22 MCP tools and routes tool requests      │
└──────┬───────────────────┬───────────────────┬──────────────┘
       │                   │                   │
┌──────▼──────┐   ┌────────▼────────┐  ┌───────▼─────────────┐
│ Workspace & │   │ AST Compression │  │ Context Intelligence │
│ Indexing    │   │ Engine          │  │ & Economics          │
│             │   │                 │  │                      │
│ workspace   │   │ parser.ts       │  │ taskUnderstanding    │
│ indexer     │   │ budgetManager   │  │ modelPolicy          │
│ importGraph │   │ qualityGate     │  │ qualityGate          │
│ importance  │   │ retrieveCache   │  │ economicPreflight    │
│ embedding/  │   │ tokenizer       │  │ paretoSelector       │
│ hybridRank  │   │ diffContext     │  │ economicGate         │
│ guardrails  │   │ smartCrusher    │  │ economicsEngine      │
│ cache/hash  │   │ schemaCompressor│  │ criticalMemory       │
│             │   │ terseMode       │  │ capabilityEqualizer  │
│             │   │ historyPruner   │  │ failureDetector      │
└──────┬──────┘   └────────┬────────┘  └───────┬──────────────┘
       │                   │                   │
┌──────▼───────────────────▼───────────────────▼──────────────┐
│ Local Persistence & Telemetry                               │
│ .shanaxon/cache.json, .shanaxon/memory.json,                │
│ .shanaxon/economics_ledger.json,                            │
│ .shanaxon/retrieve_cache.json, telemetry_ledger.json        │
└─────────────────────────────────────────────────────────────┘
```

### 3.1 Core Modules

- `src/core/parser.ts` — multi-language AST parsing and tiered compression.
- `src/core/budgetManager.ts` — token-budget enforcement via tier escalation/omission using heuristic token estimates.
- `src/core/retrieveCache.ts` — hash-based original-source cache and `[shanaxon:retrieve hash=...]` marker formatting/overhead estimation.
- `src/core/importGraph.ts` — import graph, PageRank centrality, blast-radius analysis.
- `src/core/guardrails.ts` — workspace containment (lexical + realpath) and secret-file blocking.
- `src/core/cache.ts`, `src/core/hashCache.ts` — in-memory/disk AST caching with content-hash and mtime invalidation.
- `src/core/smartCrusher.ts`, `src/core/schemaCompressor.ts`, `src/core/diffContext.ts`, `src/core/terseMode.ts` — output/schema/diff/prompt compression helpers.
- `src/core/embeddingRanker.ts`, `src/core/hybridRanker.ts` — optional semantic ranking with lexical fallback.
- `src/core/workspaceIndexer.ts`, `src/core/importanceScorer.ts`, `src/core/contextReceipt.ts` — workspace walking, scoring, and receipts.

### 3.2 Context Intelligence Modules (`src/intelligence/`)

- Task classification/model policy: `taskUnderstanding.ts`, `modelPolicy.ts`.
- Memory/equalization/failure detection: `criticalMemory.ts`, `capabilityEqualizer.ts`, `failureDetector.ts`, `evidenceLayer.ts`.
- Economics pipeline: `baselineAnalyzer.ts`, `economicPreflight.ts`, `paretoSelector.ts`, `economicGate.ts`, `economicsEngine.ts`, `economicsAggregator.ts`, `attemptTracker.ts`, `optimizationMetadata.ts`.

### 3.3 Validation & Reporting Modules

- `src/validation/corpusBuilder.ts` — builds a 200-task local corpus from workspace snapshots and self-contained synthetic fixtures; provenance ratios are computed from actual task provenance.
- `src/validation/economicValidator.ts`, `realWorldBenchmark.ts` — runs the offline three-question validation over the local corpus.
- `src/validation/qualityEvaluator.ts` — deterministic quality gate plus optional local rule-based heuristic proxy.
- `src/validation/tokenAccuracyValidator.ts` — compares two local heuristic token estimators; does not use an external tokenizer.
- `src/validation/optimizerCalibrator.ts` — measures wall-clock/CPU/memory around actual compression calls and estimates overhead cost from a configured rate.
- `src/validation/realProviderExperiment.ts`, `realLLMClient.ts`, `providerValidationReporter.ts` — provider experiment harness, mock-capable when no API key is present.
- `src/reporting/validationReporter.ts` — renders markdown validation reports.
- `src/benchmark/benchmarkRunner.ts` — deterministic component benchmark suite.

---

## 4. MCP Tool Surface (22 Tools)

1. `fetch_optimized_repository_map`
2. `read_optimized_file`
3. `get_file_diff_context`
4. `reindex_workspace`
5. `get_token_savings_report`
6. `prune_chat_history`
7. `retrieve_original`
8. `compress_output`
9. `stabilize_prompt`
10. `get_terse_system_prompt`
11. `compress_mcp_schemas`
12. `get_blast_radius`
13. `get_context_receipt`
14. `analyze_task`
15. `store_critical_memory`
16. `recall_critical_memory`
17. `list_critical_memory`
18. `delete_critical_memory`
19. `equalize_context`
20. `detect_agent_failure`
21. `run_benchmark`
22. `get_optimization_receipt`

`read_optimized_file` and `fetch_optimized_repository_map` enforce hard `maxTokenBudget` limits against the complete emitted response (using the local heuristic estimator): headers, framing, retrieve markers, omitted placeholders, and receipt footer. Retrieve markers are injected only after final tier/budget selection. When a tight budget cannot fit everything, the receipt footer is dropped before files are omitted; a last-resort `[omitted]` placeholder (or empty string below that) guarantees the cap. `resolveMaxTokenBudget` rejects explicit non-positive or sub-minimum (`< 4` tokens) budgets with an MCP error. The final response sample shows the cap including the receipt footer when present.

---

## 5. Compression & Reversibility Flow

```
Input source
   │
   ├─ parse with Tree-Sitter (or regex fallback)
   ├─ select tier (normal / medium / aggressive)
   ├─ apply compression transformations
   ├─ run deterministic quality gate
   ├─ evaluate preflight / Pareto / economic gate
   ├─ enforce token budget including marker overhead
   ├─ persist original text in retrieve cache
   ├─ append [shanaxon:retrieve hash=<sha256-prefix>] marker
   └─ fit complete response within maxTokenBudget (drop footer, then omit lowest-importance files)
```

`retrieve_original` looks up a marker hash and returns the exact original text, including after a server restart because the cache is flushed to `.shanaxon/retrieve_cache.json`.

---

## 6. Configuration & Environment

Priority: environment variables > `.shanaxon.json` > built-in defaults.

Example `.shanaxon.json`:

```json
{
  "defaultTier": "aggressive",
  "showInlineSummary": true,
  "enableSemanticRanking": false,
  "activeModel": "claude-3-7-sonnet",
  "pricingModel": "claude-sonnet-4",
  "enableIntelligencePipeline": true,
  "enableCapabilityEqualization": true,
  "enableCriticalMemory": true,
  "enableQualityGate": true,
  "qualityGateMinRetention": 0.80,
  "economics": {
    "enabled": true,
    "optimizerCostMode": "estimated",
    "optimizerCostPerSecond": 0.001,
    "minimumSavingsUsd": 0.00001,
    "minimumSavingsPercent": 1.0,
    "qualityFloor": 0.80,
    "trackRetries": true,
    "enablePreflight": true
  },
  "alwaysInclude": ["src/types/**/*.ts"],
  "preserveCommentPatterns": ["TODO", "FIXME", "@api", "@public"],
  "cacheStrategy": "disk",
  "cachePath": ".shanaxon/cache.json",
  "telemetryRotationLimit": 500
}
```

Common overrides:

- Compression/cache: `SHANAXON_DEFAULT_TIER`, `SHANAXON_MAX_BUDGET`, `SHANAXON_CACHE_PATH`, `SHANAXON_CACHE_STRATEGY`, `SHANAXON_SHOW_INLINE_SUMMARY`, `SHANAXON_SEMANTIC_RANKING`, `SHANAXON_GIT_AWARE_TIERS`.
- Intelligence: `SHANAXON_ACTIVE_MODEL`, `SHANAXON_PRICING_MODEL`, `SHANAXON_QUALITY_GATE`, `SHANAXON_CRITICAL_MEMORY`, `SHANAXON_MEMORY_PATH`.
- Economics: `SHANAXON_ECONOMICS_ENABLED`, `SHANAXON_MIN_SAVINGS_USD`, `SHANAXON_MIN_SAVINGS_PCT`, `SHANAXON_QUALITY_FLOOR`, `SHANAXON_OPTIMIZER_COST_PER_SECOND`.
- Validation/dev-only: `SHANAXON_ENABLE_HEURISTIC_PROXY`.

Ignore files use `.shanaxonignore`; cache/config files live under `.shanaxon/`.

---

## 7. Validation Architecture & Honest Limits

- **Token counting**: `Tokenizer.countTokens()` is a local char-ratio heuristic that varies by file extension and code/comment/whitespace mix. It is **not** a BPE tokenizer and is not calibrated to provider usage headers.
- **Corpus**: the offline corpus (`validation/corpus/corpus_v1.json`, v1.1.0) is local/generated: local workspace snapshots plus self-contained synthetic fixtures. No upstream repositories or commit SHAs are pinned.
- **Quality evaluation**: deterministic AST/signature/comment/overlap checks are mandatory. The optional "heuristic proxy" is local rule-based and calls no external API; evaluation cost is always $0.
- **Overhead calibration**: wall-clock/CPU time wrap the actual `engine.compress` call; cost is estimated using a configured rate (default `$0.001/sec`), not measured provider spend.
- **Real-provider experiment**: runs in mock mode without an API key; mock results are simulated and clearly labeled.
- **E2E verification**: `npm run verify:e2e` spawns the compiled stdio MCP server and checks tool responses, hard budgets, markers, exact round-trip retrieval, receipts, benchmark execution, and cross-session retrieval.
- **Deterministic benchmark**: `npm run verify:benchmark` (and the `run_benchmark` MCP tool) exercises 50 component-level scenarios.

These checks verify local behavior and invariants; they do not constitute a live-LLM answer-quality study or provider invoice audit.
