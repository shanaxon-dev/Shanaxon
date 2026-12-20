# SHANAXON OPTIMIZATION ENGINE — TECHNICAL HANDOFF

> **Document Type**: Current technical handoff
> **Project**: Shanaxon (formerly referenced internally as Tokenist)
> **Version**: 6.1.1
> **Runtime**: Node.js >= 18 / TypeScript
> **Transport**: MCP `stdio` JSON-RPC
> **License**: MIT

---

## 1. Overview

Shanaxon is a local context-optimization layer for AI coding agents. It exposes 22 MCP tools over `stdio`, plus CLI utilities for initialization, benchmarking, telemetry export, and a local analytics dashboard.

Its main responsibilities:

1. Parse and compress source code using Tree-Sitter WASM AST transformations.
2. Keep compression reversible through hash-based retrieve markers.
3. Fit selected context into hard token budgets.
4. Score structural quality deterministically and abstain when optimization is unsafe or uneconomic.
5. Provide context-intelligence helpers (task classification, model policies, memory, equalization, failure detection, receipts).
6. Store caches, memory, receipts, and telemetry locally.

---

## 2. Repository Structure

```
src/
├── index.ts                  # CLI entrypoint + stdio MCP server bootstrap
├── server.ts                 # McpCompressionServer: 22 MCP tools
├── types/index.ts            # Shared types
├── core/
│   ├── parser.ts             # Tree-Sitter/regex AST compression engine
│   ├── tokenizer.ts          # Local heuristic token estimator (not BPE)
│   ├── budgetManager.ts      # Budget enforcement via tier escalation/omission
│   ├── retrieveCache.ts      # Hash cache + retrieve marker helpers
│   ├── importGraph.ts        # Import graph / PageRank / blast radius
│   ├── workspaceIndexer.ts   # Workspace scanning
│   ├── importanceScorer.ts   # Context importance scoring
│   ├── guardrails.ts         # Workspace containment & secret blocking
│   ├── cache.ts, hashCache.ts# AST cache with invalidation
│   ├── embeddingRanker.ts    # Optional lazy ONNX embeddings
│   ├── hybridRanker.ts       # BM25 + optional semantic ranking
│   ├── smartCrusher.ts       # JSON/log/stack-trace crushing
│   ├── schemaCompressor.ts   # MCP schema compression
│   ├── diffContext.ts        # Git diff context extraction
│   ├── terseMode.ts          # Terse system prompt directives
│   ├── queryAdapter.ts       # Query symbol/file extraction
│   ├── languageRegistry.ts   # Extension-to-grammar mapping
│   └── verify_mcp_e2e.ts     # Real stdio MCP E2E verification
├── intelligence/
│   ├── taskUnderstanding.ts  # Prompt task classification
│   ├── modelPolicy.ts        # Model tier caps
│   ├── qualityGate.ts        # Multi-signal structural quality gate
│   ├── contextImportanceEngine.ts
│   ├── evidenceLayer.ts
│   ├── criticalMemory.ts     # .shanaxon/memory.json persistence
│   ├── capabilityEqualizer.ts
│   ├── failureDetector.ts
│   ├── baselineAnalyzer.ts
│   ├── economicPreflight.ts
│   ├── paretoSelector.ts
│   ├── economicGate.ts
│   ├── economicsEngine.ts    # ModelPricingRegistry + cost calculations
│   ├── economicsAggregator.ts# .shanaxon/economics_ledger.json
│   ├── attemptTracker.ts
│   └── optimizationMetadata.ts
├── middleware/
│   ├── promptRouter.ts
│   └── historyPruner.ts
├── validation/
│   ├── corpusBuilder.ts      # Local snapshots + synthetic fixtures
│   ├── economicValidator.ts  # Three-question validation
│   ├── qualityEvaluator.ts   # Deterministic + optional local heuristic proxy
│   ├── tokenAccuracyValidator.ts # Heuristic vs heuristic comparison
│   ├── optimizerCalibrator.ts# Runtime overhead measurement
│   ├── realWorldBenchmark.ts # Offline corpus orchestration
│   ├── eligibleTaskBuilder.ts
│   ├── realLLMClient.ts
│   ├── realProviderExperiment.ts
│   ├── decisionDiagnostic.ts
│   └── providerValidationReporter.ts
├── reporting/validationReporter.ts
├── benchmark/benchmarkRunner.ts # 50 deterministic scenarios
├── telemetry/                # Ledger, console reports, provider usage capture
├── adapters/platformAdapter.ts
├── security/tenantIsolation.ts
├── dashboard/server.ts
└── cli/                      # init, export
```

---

## 3. Dependencies

Core runtime dependencies:

- `@modelcontextprotocol/sdk`
- `web-tree-sitter`
- `tree-sitter-wasms`
- `ignore`

Optional:

- `@xenova/transformers` is **lazy-loaded** only when local semantic embeddings are enabled. If absent, Shanaxon falls back to BM25/lexical ranking. It is not required for install or build.

No cloud API keys are needed for core operation.

---

## 4. MCP Tools (22)

### Repository & file context
1. `fetch_optimized_repository_map`
2. `read_optimized_file`
3. `get_file_diff_context`
4. `get_blast_radius`
5. `reindex_workspace`
6. `retrieve_original`

### Compression & prompt utilities
7. `compress_output`
8. `prune_chat_history`
9. `stabilize_prompt`
10. `get_terse_system_prompt`
11. `compress_mcp_schemas`

### Intelligence, memory & reporting
12. `analyze_task`
13. `store_critical_memory`
14. `recall_critical_memory`
15. `list_critical_memory`
16. `delete_critical_memory`
17. `equalize_context`
18. `detect_agent_failure`
19. `get_token_savings_report`
20. `get_context_receipt`
21. `get_optimization_receipt`
22. `run_benchmark`

---

## 5. Compression & Retrieval Design

- `CodeCompressionEngine` parses source files with WASM Tree-Sitter grammars (regex fallback where needed).
- Tiers: `normal` (safe comment/whitespace cleanup), `medium` (control-flow body elision), `aggressive` (stronger structural reduction). The quality gate can reject unsafe output.
- `read_optimized_file` and `fetch_optimized_repository_map`:
  - evaluate tiers and candidates;
  - resolve `maxTokenBudget` via `resolveMaxTokenBudget` (explicit invalid or `< 4` budgets return an MCP error);
  - enforce `maxTokenBudget` including reserved retrieve-marker overhead, then fit the complete emitted response (headers, framing, markers, omitted placeholders, receipt footer) via `renderReceiptedResponse`;
  - drop the receipt footer before omitting lowest-importance files when tight budgets require a choice; last resort is a minimal `[omitted]` placeholder or empty string;
  - inject `[shanaxon:retrieve hash=<hash>]` markers only after final selection;
  - flush `.shanaxon/retrieve_cache.json` before returning;
  - recompute token counts/quality/receipts after marker injection and final response fitting; when a receipt footer is emitted, `Budget Utilization` reflects full response tokens.
- `retrieve_original` returns the exact original source for a marker hash, including across sessions.
- Retrieve markers look like: `/* [shanaxon:retrieve hash=abcd1234] ... */`.

---

## 6. Token Estimation, Quality & Economics

### Token estimation
`Tokenizer.countTokens()` is a **local heuristic**: character counts split by extension and code/comment/whitespace mix. It is not a BPE tokenizer (cl100k/o200k) and is not calibrated against provider billing.

### Quality evaluation
- Mandatory deterministic gate checks API surface, full identifier retention, dependency retention, signature parameters, constraint comments, and keyword overlap.
- Optional local "heuristic proxy" (`SHANAXON_ENABLE_HEURISTIC_PROXY=true`) scores length retention, keyword overlap, and symbol preservation with simple rules. It is not an LLM judge, calls no external API, and costs $0.

### Economic pipeline
1. `analyzeBaseline` estimates baseline tokens/cost.
2. `shouldAttemptOptimization` skips tiny requests.
3. Candidate tiers are scored for quality and projected cost.
4. `evaluateParetoTradeoff` filters by quality floor.
5. `evaluateEconomicGate` includes optimizer overhead and retry costs; falls back to baseline if quality fails, savings are below thresholds, or overhead dominates. Unknown pricing falls back to token-savings economics.

Optimizer overhead is measured as wall-clock/CPU around actual `engine.compress` invocations and priced at a configurable rate (`SHANAXON_OPTIMIZER_COST_PER_SECOND`, default `$0.001/sec`). It is an estimate, not provider billing.

---

## 7. Configuration & Persistence

Priority: `SHANAXON_*` env vars > `.shanaxon.json` > defaults.

Key environment variables:

```
SHANAXON_DEFAULT_TIER=aggressive
SHANAXON_MAX_BUDGET=8000
SHANAXON_CACHE_PATH=.shanaxon/cache.json
SHANAXON_ACTIVE_MODEL=claude-3-7-sonnet
SHANAXON_PRICING_MODEL=claude-sonnet-4
SHANAXON_QUALITY_GATE=true
SHANAXON_ECONOMICS_ENABLED=true
SHANAXON_MIN_SAVINGS_USD=0.00001
SHANAXON_MIN_SAVINGS_PCT=1.0
SHANAXON_OPTIMIZER_COST_PER_SECOND=0.001
```

Persistence locations:

- `.shanaxon/cache.json` — AST cache
- `.shanaxon/memory.json` — critical memory
- `.shanaxon/economics_ledger.json` — economics receipts
- `.shanaxon/retrieve_cache.json` — CCR original-content cache
- `.shanaxon/provider_usage_ledger.json` — provider usage telemetry
- `.shanaxonignore` — custom ignore patterns

---

## 8. Validation & Verification

Scripts:

- `npm run build` — compile TypeScript and copy assets.
- `npm run verify:e2e` — spawns `node dist/index.js` over real MCP stdio and verifies tool flows, markers, hard budgets, exact round-trip retrieval, receipts, compression, `run_benchmark`, and cross-session retrieve.
- `npm run verify:benchmark` — deterministic 50-scenario component suite.
- `npm run validate` — offline 200-task local-corpus validation.
- `npm run validate:real` — provider experiment harness (mock mode without API key).

Validation honesty constraints:

- Corpus `validation/corpus/corpus_v1.json` (v1.1.0) contains local workspace snapshots and synthetic fixtures only; no upstream repositories or pinned SHAs.
- Token counts are heuristic estimates; estimator comparison uses local heuristics as mutual reference.
- Quality evaluation is deterministic/local; `evaluationCostUsd` is $0.
- Mock provider mode is explicitly labeled and does not represent real billing or answer quality.
- Deterministic benchmark success does not prove downstream LLM answer quality or universal token savings.

---

## 9. Integration Notes (FinOps / Gateway)

Shanaxon runs standalone locally. It does not currently provide:

- multi-tenant auth or organization key management;
- centralized cloud ledger sync;
- live provider billing reconciliation;
- HTTP auth middleware for gateway deployment.

A FinOps gateway integration would need to add tenant/auth middleware, a telemetry push/DB adapter, dynamic pricing sync, and centralized receipt storage. Existing local JSON ledgers can serve as the data contract for such an adapter.

---

## 10. Known Limitations & Next Steps

1. Improve token estimation calibration using real provider usage data (without claiming BPE accuracy until measured).
2. Expand local/synthetic corpus with real-world benchmark inputs if licensing/provenance is verified and documented.
3. Add automated tests for the validation modules and E2E flows in CI.
4. Keep tool descriptions and reports free of unmeasured numeric marketing claims.
5. Evaluate downstream answer quality only through a clearly separated, explicitly configured evaluation harness.
