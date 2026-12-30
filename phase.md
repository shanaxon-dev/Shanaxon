# Incremental Implementation Phase Roadmap (phase.md)
## Project Name: Shanaxon — Open-Source Local Context Optimization Layer
## Version: 6.1.1
## Note: Historical roadmap log. Current implementation details and honest validation limits are documented in `architecture.md`, `OPTIMIZER_TECHNICAL_HANDOFF.md`, and `V6_1_CLAIM_EVIDENCE_MATRIX.md`.

---

## 1. Roadmap Overview & Philosophy

Shanaxon is built on a **严格零成本 (Strictly Zero-Cost) Mandate** — every library, model, and dependency is 100% free and open-source. No cloud APIs. No hidden costs.

This roadmap evolves through **12 sequential phases**, each independently testable and shippable. Phases 1–9 are **complete and production-verified**. Phases 10–12 represent the roadmap to enterprise-grade adoption and the finest developer tool in its category.

---

## 2. Phase-by-Phase Execution Breakdown

### ✅ Phase 1: Environment Initialization & Windows Path Guardrails [COMPLETED]
*   **Task 1.1:** Initialized package context, installed TypeScript strict dev dependencies.
*   **Task 1.2:** Implemented `src/core/guardrails.ts` with cross-platform path normalization.
*   **Task 1.3:** Built `src/core/verify.ts` — validated correct path resolution across PowerShell and bash.
*   **Outcome:** All cross-platform file access guardrails verified and locked.

---

### ✅ Phase 2: Core AST Extraction Engine [COMPLETED]
*   **Task 2.1:** Installed `web-tree-sitter@0.20.8` + `tree-sitter-wasms` — bypasses Windows C++/Python build failures entirely.
*   **Task 2.2:** Built `src/core/parser.ts` — `CodeCompressionEngine` with 3 compression profiles.
*   **Task 2.3:** Verified via `src/core/verify_parser.ts` (fixture line-reduction check on the verification sample).
*   **Outcome:** AST parser with tiered compression; savings vary by file and are measured per file rather than claimed as a universal percentage.

---

### ✅ Phase 3: Model Context Protocol (MCP) Integration Layer [COMPLETED]
*   **Task 3.1:** Installed `@modelcontextprotocol/sdk`. Initialized `src/server.ts` and `src/index.ts`.
*   **Task 3.2:** Registered `fetch_optimized_repository_map` and `read_optimized_file` tools.
*   **Task 3.3:** Configured stdio transport. Verified MCP handshake, tool listing, and path traversal blocking.
*   **Outcome:** Full MCP server running on stdio — tested end-to-end.

---

### ✅ Phase 4: Prompt Interception & History Middleware [COMPLETED]
*   **Task 4.1:** Built `src/middleware/historyPruner.ts` — sliding window, stack trace collapse, terminal dump replacement.
*   **Task 4.2:** Built `src/middleware/promptRouter.ts` — keyword-based write-intent detection + raw code swapping.
*   **Task 4.3:** Verified via `src/core/verify_middleware.ts` — all pruning and routing tests passed.
*   **Outcome:** Multi-turn conversation pruning/routing helpers verified by local tests.

---

### ✅ Phase 5: E2E Integration & Production Compile [COMPLETED]
*   **Task 5.1:** Fixed strict TypeScript type annotations. Added `"jsx": "react"`. Built via `npm run build`.
*   **Task 5.2:** Ran compiled verification scripts available at that phase.
*   **Task 5.3:** Cleaned debug artifacts. Verified production `dist/` layout.
*   **Outcome:** Clean production build with zero TypeScript errors.

---

### ✅ Phase 6: Multi-Language Support & Smart Compression Intelligence [COMPLETED]
*   **Task 6.1:** Built `src/core/languageRegistry.ts` — extension-to-WASM-grammar mapping (9 languages).
*   **Task 6.2:** Updated `src/core/parser.ts` to dynamically resolve language from registry.
*   **Task 6.3:** Implemented Smart Comment Intelligence — preserves JSDoc/docstrings, strips license headers.
*   **Task 6.4:** Built `src/core/workspaceIndexer.ts` — `.gitignore`-aware recursive crawler.
*   **Task 6.5:** Added `reindex_workspace` MCP tool.
*   **Task 6.6:** Verified via `src/core/verify_multilang.ts` — Python, Go, Rust all pass.
*   **Outcome:** 9-language support with intelligent comment filtering.

---

### ✅ Phase 7: Token Budget Manager & Incremental Caching [COMPLETED]
*   **Task 7.1:** Built `src/core/budgetManager.ts` — local heuristic token estimator + greedy tier escalation.
*   **Task 7.2:** Built `src/core/importGraph.ts` — AST-based import dependency tracker.
*   **Task 7.3:** Updated `promptRouter.ts` to inject 1-hop dependency signatures on edit intents.
*   **Task 7.4:** Built `src/core/cache.ts` — in-memory LRU cache with mtime invalidation.
*   **Task 7.5:** Added `maxTokenBudget?` parameter to both MCP tools.
*   **Task 7.6:** Verified via `src/core/verify_budget.ts` — all budget, dependency, and cache tests pass.
*   **Outcome:** Adaptive budget enforcement + instant cache hits.

---

### ✅ Phase 8: Embedding Semantic Ranker & Telemetry Dashboard [COMPLETED]
*   **Task 8.1:** Added optional lazy `@xenova/transformers` ONNX embedding path with lexical fallback when the package is absent.
*   **Task 8.2:** Built `src/core/embeddingRanker.ts` — `all-MiniLM-L6-v2` local CPU inference.
*   **Task 8.3:** Integrated ranker into server tool handlers with `semanticQuery` parameter.
*   **Task 8.4:** Built `src/telemetry/metricsCollector.ts` — JSON ledger logging.
*   **Task 8.5:** Built `src/telemetry/terminalConsole.ts` — ASCII progress bar dashboard.
*   **Task 8.6:** Added `get_token_savings_report` MCP tool.
*   **Task 8.7:** Verified via `src/core/verify_embedding.ts` — semantic ranking + telemetry pass.
*   **Task 8.8:** Built `src/types/index.ts` — consolidated TypeScript type declarations.
*   **Outcome:** Semantic file ranking + local telemetry tracking.

---

### ✅ Phase 9: Production Hardening & Developer Experience [COMPLETED]
*   **Task 9.1:** Built `src/core/configLoader.ts` — loads and validates `.shanaxon.json` config.
*   **Task 9.2:** Enhanced `src/core/cache.ts` — disk-persistent LRU with debounced JSON flush.
*   **Task 9.3:** Enhanced `src/core/workspaceIndexer.ts` — parallel `Promise.all` crawling.
*   **Task 9.4:** Added inline per-call savings summary to every `read_optimized_file` response.
*   **Task 9.5:** Lazy-loaded ONNX embedding ranker — cold startup now < 200ms.
*   **Task 9.6:** Added telemetry ledger rotation with automatic archiving at configurable limit.
*   **Task 9.7:** Added graceful handling for unsupported file types (.json, .md) and security block for credentials.
*   **Task 9.8:** Created [README.md](file:///j:/T-V1/README.md) with quick install, MCP config snippets, and benchmark data.
*   **Task 9.9:** Built standalone `npm run benchmark` CLI tool.
*   **Task 9.10:** Verified all Phase 9 features via `src/core/verify_production.ts`. All tests pass.
*   **Outcome:** Production-grade release. 85.3% token reduction. < 200ms cold start. Disk-persistent cache. Benchmark tool. Full documentation.

---

---

## ⚠️ REAL-WORLD READINESS REMEDIATION (Phases 10A–10G)
*These phases must be completed BEFORE any distribution or adoption work. They address the concrete bugs, data-integrity issues, and credibility gaps identified in the December 2026 codebase audit. Each phase is independently testable and shippable.*

---

### 🔴 Phase 10A: Data Integrity — Async Writes & Concurrency Safety [BLOCKER]
*Objective: Eliminate the two concurrency bugs that corrupt production data under real-world MCP usage.*

**Problem 1 — EconomicsAggregator synchronous disk writes:**
`EconomicsAggregator.persistToDisk()` calls `fs.writeFileSync` on every `recordReceipt` call with no debouncing and no atomic-rename guard. `MetricsCollector` already does this correctly. `EconomicsAggregator` must match it.

**Problem 2 — Import graph shared mutable state:**
`McpCompressionServer.importGraph` is a single instance. Both `get_blast_radius` and `fetchRepositoryMap` call `importGraph.clear()` then rebuild. Concurrent calls race to clear and rebuild the same graph.

#### Task 10A.1: Fix EconomicsAggregator persistence
*   Convert `persistToDisk()` from `writeFileSync` to `fs.promises.writeFile` with a temp-file + atomic rename pattern (matching `MetricsCollector`).
*   Add a serialized write queue (one inflight write at a time, next write queued) using the same `pendingFlush` pattern already in `MetricsCollector`.
*   Add debounce: batch writes within a 500ms window, flush at process exit.
*   File: `src/intelligence/economicsAggregator.ts`

#### Task 10A.2: Fix import graph concurrency
*   Remove `importGraph` as a shared mutable field on `McpCompressionServer`.
*   On each `fetchRepositoryMap` or `get_blast_radius` call, construct a **new local `ImportGraph` instance** scoped to that request.
*   Cache the built graph keyed by `(workspaceRoot, reindexTimestamp)` with a 60-second TTL so repeated calls within the same minute reuse the result instead of re-crawling.
*   File: `src/server.ts`, `src/core/importGraph.ts`

#### Task 10A.3: Verify
*   Write `src/core/verify_data_integrity.ts`:
    - Fires 10 concurrent `recordReceipt` calls and asserts the ledger file is valid JSON afterward.
    - Fires 3 concurrent blast-radius calls on the same workspace and asserts all three return consistent, non-empty results.
*   Run via `npm run verify:integrity`.

---

### 🔴 Phase 10B: Tokenizer Accuracy — Replace Char-Ratio with Real BPE [HIGH]
*Objective: Make budget enforcement, savings reports, and economic gate decisions based on accurate token counts, not a fixed char-ratio approximation.*

**Problem:**
`Tokenizer.countTokens` applies a fixed chars-per-token ratio (2.8 for TS/JS, 3.1 for Python). Real cl100k_base BPE counts diverge by 15–30% on symbol-dense or heavily indented code. Budget caps, Pareto candidate selection, and all savings numbers flow from this estimator.

**Decision — `tiktoken-node` (zero-cloud, local WASM):**
*   `tiktoken-node` ships a precompiled WASM BPE encoder for cl100k_base and o200k_base. Zero network calls, works offline, ~2ms per file.
*   Add as a **runtime dependency** with the char-ratio estimator retained as a fallback if the WASM fails to load.

#### Task 10B.1: Add tiktoken-node dependency
*   `npm install tiktoken-node` and add to `package.json` dependencies.
*   Verify it loads on the target Node ≥18 / Windows environment.

#### Task 10B.2: Update Tokenizer
*   In `src/core/tokenizer.ts`, add a primary path: attempt `tiktoken-node` BPE encoding using `cl100k_base` (covers Claude, GPT-4o, Gemini via shared vocabulary approximation).
*   Retain the existing char-ratio logic as a named function `countTokensHeuristic` for the fallback case.
*   Export the same `countTokens(text, filePath?)` signature — no call-site changes needed.
*   Log a one-time warning on first fallback: `"[Shanaxon] BPE tokenizer unavailable, falling back to heuristic estimator. Token counts may be ~20% less accurate."`

#### Task 10B.3: Update tool description honesty
*   In `src/server.ts` tool descriptions for `get_token_savings_report` and `get_context_receipt`, change wording from "heuristic estimates" to "BPE-counted" (or retain the disclaimer if still using heuristic fallback, dynamically).

#### Task 10B.4: Verify
*   `src/core/verify_tokenizer.ts`: compare BPE count vs. heuristic on 5 known fixtures; assert BPE is within 5% of a precomputed reference value.

---

### 🔴 Phase 10C: Quality Gate Deduplication — One Authoritative Decision Per Request [HIGH]
*Objective: The quality gate is currently evaluated 3 separate times on the same content per request (inside economicDecisionService, inside budgetManager, and directly in server.ts). This wastes CPU and can produce contradictory decisions.*

**Problem:**
1. `evaluateEconomicDecision` → calls `evaluateQualityGate` once per tier (up to 3 calls).
2. `enforceBudget` → calls `evaluateQualityGate` again at each escalation step.
3. `server.ts` handler → calls `evaluateQualityGate` a third time after budget enforcement.

The third call uses the same content as the second, burning CPU and potentially contradicting the economic decision already made.

#### Task 10C.1: Introduce a QualityGateCache per request
*   Add a lightweight `Map<string, QualityGateResult>` keyed by `hash(content + tier + qualityFloor)` to `src/intelligence/qualityGate.ts`.
*   Scope it to the request (pass it as an optional parameter, not a module-level singleton).
*   On hit: return the cached result. On miss: compute, cache, return.
*   This eliminates duplicate computation without changing any call signatures.

#### Task 10C.2: Remove the redundant post-budget quality check in server.ts
*   The final quality re-evaluation in the `read_optimized_file` handler after `enforceBudget` is redundant — `enforceBudget` already gates quality at each escalation step.
*   Remove the standalone `evaluateQualityGate` call that happens after `renderReceiptedResponse`.
*   The authoritative `qualityPassed` / `qualityScore` from `evaluateEconomicDecision` are the values to surface in the receipt.
*   File: `src/server.ts`

#### Task 10C.3: Verify
*   Add a call counter to `evaluateQualityGate` in test mode; assert it is called at most `(number of tiers tried)` times per `read_optimized_file` invocation, not more.

---

### 🟡 Phase 10D: Task Classification Robustness [MEDIUM]
*Objective: Prevent task misclassification from silently permitting more aggressive compression than the actual task warrants.*

**Problem:**
`classifyTask` uses winner-takes-all scoring with no word-boundary anchoring on several patterns. A prompt like "fix the architecture design" scores `architecture_design` (more keywords), when the operative intent is `bug_investigation`. Task type sets the minimum retention threshold, so misclassification lowers the quality floor on the wrong file.

#### Task 10D.1: Add word-boundary anchors to all keyword patterns
*   Audit every pattern in `src/intelligence/taskUnderstanding.ts`.
*   Wrap bare string checks in `\b...\b` word-boundary regex or use whole-word matching.
*   Add a negative list: patterns like "unmodify", "re-architect", "extended" that currently match but should not.

#### Task 10D.2: Switch from winner-takes-all to weighted-primary scoring
*   Instead of picking the task type with the highest raw keyword count, weight by keyword specificity (action verbs beat noun phrases).
*   `fix`, `bug`, `error`, `crash`, `broken` → `bug_investigation` with high weight.
*   `architecture`, `design` as nouns without an action verb → lower weight.
*   Add a tiebreaker: when two task types are within 1 keyword of each other, default to the type with the **higher** retention threshold (more conservative).

#### Task 10D.3: Verify
*   Add 10 test prompts covering ambiguous cases to `src/core/verify_task_classification.ts`.
*   Assert correct classification and that the retention threshold returned is never lower than it should be for the ambiguous case.

---

### 🟡 Phase 10E: Savings Reporting — Simple Session Token Counter [MEDIUM]
*Objective: Show the user exactly one honest number after each session: "Shanaxon saved X tokens this session." No FinOps depth. No dollar projections beyond a single configurable-model estimate.*

**Problem (current state):**
The economics aggregator computes complex multi-field reports with USD figures derived from heuristic tokens × hardcoded prices, presented as authoritative. The numbers are estimates of estimates. Pricing is hardcoded with no staleness detection.

**What we want instead:**
```
Shanaxon session summary
  Files processed : 23
  Tokens saved    : 14,820  (BPE-counted)
  Est. cost saved : ~$0.044  (at claude-sonnet-4 $3.00/1M — configure via pricingModel)
```

#### Task 10E.1: Simplify the session summary surface
*   Add a `SessionSummary` struct to `src/telemetry/metricsCollector.ts`:
    - `filesProcessed`, `totalBaselineTokens`, `totalOptimizedTokens`, `tokensSaved`, `sessionStartedAt`
    - One optional field: `estimatedCostSavedUsd` — computed only if `pricingModel` is set in config and the model is in the registry.
*   The `get_token_savings_report` MCP tool returns this struct plus a plain-English summary string. Remove the multi-field USD breakdowns that give false precision.

#### Task 10E.2: Add pricing staleness detection
*   Add an `expiresAfterDays` field to each entry in `ModelPricingRegistry` (default 90 days).
*   On model cost calculation, if `Date.now() - effectiveFrom > expiresAfterDays`, emit a warning string: `"Pricing for <model> may be outdated (last updated <date>). Configure pricingModel or check provider pricing."` and downgrade confidence to `PRICE_STALE`.
*   The economic gate treats `PRICE_STALE` the same as `PRICE_UNAVAILABLE` — falls back to token-savings-only logic, so no optimization is blocked, just the dollar figure is omitted.

#### Task 10E.3: Update tool descriptions
*   `get_token_savings_report`: change description to "Returns how many tokens Shanaxon saved this session and an optional cost estimate. Token counts use BPE when available, heuristic otherwise."
*   Remove any description language that implies provider-verified savings or invoice-level accuracy.

---

### 🟡 Phase 10F: Validation Corpus Credibility [MEDIUM]
*Objective: Make the 200-task validation corpus actually represent real-world diversity so the quality pass rate and token reduction numbers mean something outside Shanaxon's own codebase.*

**Problems:**
1. 106 synthetic tasks cycle through 4–6 tiny templates (~143–184 tokens each) ~20–26 times. These inflate task count without adding information.
2. ~20 Rust "prose" tasks always return `SKIP_TOO_SMALL` — they are known no-ops padding the count.
3. The 94 "local workspace" tasks are all from Shanaxon's own source files — the compressor was built on these files.

#### Task 10F.1: Remove/replace degenerate corpus entries
*   Remove the ~20 Rust-prose tasks that always return `SKIP_TOO_SMALL`. Replace with actual Rust files from public MIT-licensed repos (e.g. tokio, serde) of 500+ tokens.
*   De-duplicate the synthetic templates: reduce from 4 templates × 20–26 repetitions to 4 templates × 3 task-types = 12 unique synthetic entries.

#### Task 10F.2: Add external open-source fixtures
*   Add 30 files from public MIT/Apache-2.0 repositories across 5 languages (TypeScript, Python, Go, Rust, Java) sourced from popular OSS projects (e.g. VS Code, Django, Go standard library, ripgrep, Spring).
*   Each fixture must be 300–3,000 tokens — the realistic range for files an AI agent would read.
*   Document provenance (repo, commit SHA, license) in the corpus JSON.

#### Task 10F.3: Re-run validation and update claims
*   Run `npm run validate` with the updated corpus.
*   Update `validation/reports/validation_run_<date>.json` and `V6_1_CLAIM_EVIDENCE_MATRIX.md` with the new numbers.
*   If quality pass rate drops below 95% on external fixtures, treat as a regression to fix before shipping.

---

### 🔴 Phase 10G: Automated Test Suite [BLOCKER — Foundation for Everything]
*Objective: Establish a real automated test suite so every fix above has a regression net and CI actually validates correctness.*

**Problem:**
There are no Jest/Vitest unit tests. The CI workflow runs `npm run build` only. All verification is standalone `verify_*.ts` scripts run manually. There is no regression coverage for the quality gate, economics pipeline, budget manager, or tokenizer.

#### Task 10G.1: Add Vitest
*   `npm install --save-dev vitest @vitest/coverage-v8`
*   Add `"test": "vitest run"` and `"test:coverage": "vitest run --coverage"` to `package.json` scripts.
*   Add `vitest.config.ts` at root pointing to `src/**/*.test.ts`.

#### Task 10G.2: Write unit tests for the five highest-risk modules
*   `src/intelligence/qualityGate.test.ts`
    - Assert quality gate passes when only comments are removed (no symbol loss).
    - Assert quality gate rejects when >20% of declared symbols are dropped.
    - Assert fallback tier is set correctly on rejection.
*   `src/core/tokenizer.test.ts`
    - Assert BPE path is used when available.
    - Assert heuristic fallback activates on WASM load failure.
    - Assert counts for 3 known fixtures are within 5% of precomputed reference values.
*   `src/intelligence/taskUnderstanding.test.ts`
    - 10 prompts covering ambiguous cases; assert correct classification.
    - Assert tiebreaker always picks the more conservative retention threshold.
*   `src/intelligence/economicsAggregator.test.ts`
    - 10 concurrent `recordReceipt` calls → assert ledger JSON is valid.
    - Assert write is debounced (only 1 file write for 10 rapid calls within 500ms).
*   `src/core/importGraph.test.ts`
    - 3 concurrent blast-radius calls → assert all return non-empty, consistent results.
    - Assert cached graph is reused within TTL, rebuilt after TTL expires.

#### Task 10G.3: Update CI workflow
*   Add `npm run test` step to `.github/workflows/ci.yml` after the build step.
*   CI fails if any test fails or coverage on the five tested modules drops below 70%.

---

### Phase Completion Summary (Updated)

| Phase | Name | Status |
|-------|------|--------|
| 1–9 | Core engine, MCP, middleware, caching, telemetry | ✅ COMPLETED |
| 10A | Data integrity: async writes + import graph concurrency | 🔴 BLOCKER |
| 10B | Tokenizer: replace char-ratio with BPE | 🔴 HIGH |
| 10C | Quality gate deduplication | 🔴 HIGH |
| 10D | Task classification robustness | 🟡 MEDIUM |
| 10E | Savings reporting: simple session token counter | 🟡 MEDIUM |
| 10F | Validation corpus credibility | 🟡 MEDIUM |
| 10G | Automated test suite (Vitest + CI) | 🔴 BLOCKER |

---

### 🔴 Phase 10: Distribution, Adoption & Developer Intelligence [DEFERRED — after 10A–10G]
*Objective: Make Shanaxon the tool that developers discover organically, install in 60 seconds, and never remove. Remove every friction point between discovery and first value.*

#### Task 10.1: npm Package Publication & `npx shanaxon init` Wizard [CRITICAL]
*   Publish `shanaxon` to npm registry under the `shanaxon` package name.
*   Implement an interactive `npx shanaxon init` setup wizard:
    - *"Which IDE are you using? (Claude Desktop / Cursor / Windsurf / VS Code)"*
    - *"What's your primary language? (TypeScript / Python / Go / Mixed)"*
    - *"What's your typical context budget? (8K / 32K / 200K)"*
    - Generates a perfect `.shanaxon.json` + prints the exact MCP JSON block to paste into the IDE
    - Runs a self-test and confirms the server is responding correctly
*   **Why Critical:** Installation should be a single command. Every step beyond that loses developers.

#### Task 10.2: Dollar Cost Estimation in Savings Report [CRITICAL]
*   Extend `src/telemetry/metricsCollector.ts` and `src/telemetry/terminalConsole.ts` with dollar cost estimates.
*   Maintain a pricing table for common models (updated quarterly):
    ```
    Claude Sonnet 4: $3.00 / 1M input tokens
    Claude Haiku 3.5: $0.80 / 1M input tokens
    GPT-4o: $2.50 / 1M input tokens
    Gemini 2.5 Pro: $1.25 / 1M input tokens
    ```
*   Add to savings report:
    ```
    Tokens Saved This Session  : 94,200
    Est. Cost Saved (Sonnet)   : ~$0.28
    Est. Monthly Savings       : ~$8.40 (at current session rate)
    ```
*   Configurable via `.shanaxon.json` → `"pricingModel": "claude-sonnet-4"`.
*   **Why Critical:** Developers don't feel tokens. They feel dollars. This single addition makes the tool's value visible and shareable.

#### Task 10.3: Git-Aware Compression Tiers (`src/core/gitAwareTier.ts`) [HIGH]
*   Query `git diff --name-only HEAD~1` to identify files changed in the last 24 hours.
*   Files modified recently → `normal` tier (developer is actively working on them — needs full detail).
*   Files untouched for 30+ days → `aggressive` tier (stable code — just signatures needed).
*   Fallback gracefully if git is not installed or workspace is not a git repo.
*   Expose via config: `"gitAwareTiers": true/false`.
*   **Why Important:** Smart context management without any user configuration — the tool just gets smarter over time.

#### Task 10.4: Context Pinning Enforcement (`src/core/configLoader.ts` + `src/server.ts`) [HIGH]
*   Implement the `alwaysInclude` config field already defined in the schema.
*   In `fetch_optimized_repository_map`: always fetch `alwaysInclude` files at `normal` tier regardless of budget.
*   In `read_optimized_file`: skip budget escalation for pinned files.
*   Support glob patterns: `"alwaysInclude": ["src/types/**", "src/api/contracts.ts"]`.
*   **Why Important:** Developers have mental models of which files are "always relevant." Pinning lets them encode that knowledge once and forget about it.

#### Task 10.5: VS Code Extension (`shanaxon-vscode/`) [HIGH — Viral Feature]
*   Build a lightweight VS Code extension (separate package within the monorepo).
*   Sidebar panel showing real-time session stats:
    ```
    ┌───────────────────────────────┐
    │  ⚡ Shanaxon Active            │
    │  Session tokens saved: 94K    │
    │  This file: 847 tokens (81%)  │
    │  Est. cost saved: $0.28       │
    │  [View Full Report]           │
    └───────────────────────────────┘
    ```
*   Status bar item showing live savings percentage as you work.
*   One-click `reindex_workspace` command from the command palette.
*   **Why Important:** Makes the tool visible. An invisible tool gets uninstalled. A VS Code extension with a live savings counter is the single most viral feature possible — developers screenshot it and share it.

#### Task 10.6: Environment Variable Config Override [HIGH — Enterprise Blocker]
*   All `.shanaxon.json` fields must be overridable via `SHANAXON_*` environment variables:
    ```bash
    SHANAXON_DEFAULT_TIER=aggressive
    SHANAXON_MAX_BUDGET=8000
    SHANAXON_CACHE_PATH=/shared/cache/shanaxon.json
    SHANAXON_SHOW_INLINE_SUMMARY=true
    SHANAXON_PRICING_MODEL=gpt-4o
    ```
*   ENV vars take priority over `.shanaxon.json` which takes priority over defaults.
*   Load ENV overrides in `src/core/configLoader.ts` after reading the file.
*   **Why Critical for Enterprise:** Docker containers, CI/CD pipelines, and remote dev environments cannot use `.shanaxon.json` files. This is a hard blocker for enterprise deployment.

#### Task 10.7: End-to-End Verification Suite (`src/core/verify_phase10.ts`) [HIGH]
*   Tests all new Phase 10 features:
    - Dollar cost estimation produces correct values for known token counts
    - Git-aware tier correctly falls back when git is unavailable
    - Context pinning files are always included at normal tier regardless of budget ceiling
    - ENV variable overrides correctly take priority over config file values
*   All tests must pass via `npm run build && node dist/core/verify_phase10.js`

---

### 🟡 Phase 11: Enterprise Features & Team Collaboration [PLANNED]
*Objective: Give enterprise teams the visibility, deployment flexibility, and audit tooling they need to adopt Shanaxon at scale.*

#### Task 11.1: Team Analytics Web Dashboard (`src/dashboard/`)
*   A zero-dependency, single-file HTML + embedded JS dashboard served at `http://localhost:3333`.
*   Launched via `npx shanaxon dashboard`.
*   Shows:
    - Team-wide token savings per day (line chart, pure SVG)
    - Per-file breakdown table sorted by most savings
    - Dollar cost savings with configurable pricing model
    - Efficiency trend chart (7-day rolling average)
*   Reads directly from `telemetry_ledger.json` — zero database, zero server.
*   **Why Important:** This is what a CTO shows in a budget meeting to justify the tool.

#### Task 11.2: Docker Image (`Dockerfile`)
*   Official `Dockerfile` for containerized MCP server deployment.
*   Base image: `node:20-alpine` (minimal surface area).
*   ENV-only configuration (no config file needed inside container).
*   Supports mounting workspace volume: `-v /path/to/project:/workspace`.
*   Publish to Docker Hub as `shanaxon/shanaxon:latest`.
*   **Why Critical:** Enterprise teams deploy shared MCP servers in containers. Without Docker support, enterprise adoption is blocked.

#### Task 11.3: Audit Log Export (`src/cli/export.ts`)
*   `npx shanaxon export --format csv --from 2026-07-01 --to 2026-07-31` command.
*   Generates a structured CSV or JSON report with:
    - Per-file token savings data
    - Compression tier used
    - Latency statistics
    - Timestamps
*   Importable into Datadog, Grafana, Excel, or any BI tool.
*   **Why Important:** Enterprise procurement teams require audit trails and exportable usage data for compliance and budgeting.

#### Task 11.4: Shared Cache Server Mode (`src/cache/sharedCacheServer.ts`)
*   When `"cacheMode": "shared"` in config, Shanaxon reads/writes from a network path or shared NFS mount.
*   Team members point to the same `SHANAXON_CACHE_PATH=/mnt/shared/shanaxon_cache.json`.
*   One team member runs `reindex_workspace` → results instantly available to all team members.
*   **Why Important:** 10 developers on the same codebase shouldn't each re-parse every file independently. Shared cache reduces team-wide compute by 90%.

#### Task 11.5: Slack / Teams Webhook Integration (`src/telemetry/webhookReporter.ts`)
*   Configure a Slack/Teams webhook URL in `.shanaxon.json`:
    ```json
    { "webhook": { "url": "https://hooks.slack.com/...", "schedule": "weekly" } }
    ```
*   Automatically sends a weekly message:
    ```
    📊 Shanaxon Weekly Report — Your team saved 1.2M tokens this week!
    Cost saved: ~$3.60 | Top file: src/api/handler.ts (91.3% reduction)
    ```
*   **Why Important:** Makes the tool visible to team leads and managers. This is how Shanaxon spreads virally through organizations.

---

### 🟡 Phase 12: Intelligence, Self-Tuning & Advanced Features [PLANNED]
*Objective: Make Shanaxon the smartest context optimizer in existence — one that learns from usage and requires zero manual tuning.*

#### Task 12.1: Usage Pattern Learning (`src/core/usageTracker.ts`)
*   Track which files are read most frequently across sessions.
*   Automatically promote most-accessed files to `normal` tier (always keep in full detail).
*   Automatically demote files not accessed in 14+ days to `aggressive` tier.
*   No configuration required — the tool tunes itself based on your real workflow.
*   **Why Important:** The best tool is the one that gets smarter the more you use it. This creates compounding value and makes Shanaxon sticky.

#### Task 12.2: Project Type Auto-Detection (`src/core/projectDetector.ts`)
*   Detect project type from `package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `pom.xml`, etc.
*   Auto-suggest optimized `.shanaxon.json` configuration:
    - Next.js project → exclude `*.stories.tsx`, `*.test.tsx`, `public/**`
    - Go microservice → exclude `vendor/**`, `*_test.go`
    - Python ML project → exclude `__pycache__`, `*.ipynb`, `.venv/**`
*   `npx shanaxon init` uses this detector to pre-fill the setup wizard.
*   **Why Important:** Zero-config experience for common project types. Most developers shouldn't need to write any configuration.

#### Task 12.3: Compression Tier Auto-Tuning (`src/core/tierTuner.ts`)
*   Track which tier produces the best LLM outcomes per file type.
*   If a developer frequently edits a file after reading its aggressive-tier version, auto-promote it to normal.
*   Works by correlating `reindex_workspace` reads → `read_optimized_file` writes → subsequent edits.
*   **Why Important:** The current tier system is static. Auto-tuning means Shanaxon gets better at predicting which files need more detail — without any user intervention.

#### Task 12.4: Context Diff Mode (`src/core/diffContext.ts`)
*   New MCP tool: `get_file_diff_context` — instead of sending the full file, sends only the changed sections + surrounding 10-line context window.
*   Ideal for code review sessions where the LLM only needs to understand recent changes.
*   Token reduction for diff-based queries: 90-95%.
*   **Why Important:** Most AI code review sessions are reviewing diffs, not entire files. This single tool makes Shanaxon indispensable for PR review workflows.

#### Task 12.5: Multi-Workspace Support (`src/core/workspaceManager.ts`)
*   Single Shanaxon server instance can manage multiple workspace roots simultaneously.
*   Developers working on microservices monorepos can query files across multiple services.
*   Config: `"workspaces": ["./service-a", "./service-b", "../shared-types"]`.
*   **Why Important:** Enterprise developers often work across multiple related repositories. Single-workspace limitation is a frustration for monorepo and polyrepo teams.

---

## 3. Development Strategy (v4.0)

```
[ Design Task ] ──► [ Code ] ──► [ Test on Real 200+ File Codebase ] ──► [ Verify ] ──► [ Lock & Ship ]
```

**v4.0 Priority Rules:**
1. **Zero friction, zero config by default:** Every new feature must work with zero configuration and only become configurable for power users.
2. **Enterprise-first reliability:** Every feature must have graceful fallback, ENV variable override, and explicit documentation.
3. **Measure everything:** Dollar cost savings must be visible at every surface — CLI, web dashboard, Slack, VS Code extension.
4. **No bloat:** Every dependency added must be justified. The strictly zero external API-call mandate is permanent.

---

## 4. Complete Phase Completion Summary

| Phase | Name | Status |
|-------|------|--------|
| 1 | Environment Initialization & Windows Path Guardrails | ✅ COMPLETED |
| 2 | Core AST Extraction Engine | ✅ COMPLETED |
| 3 | MCP Integration Layer | ✅ COMPLETED |
| 4 | Prompt Interception & History Middleware | ✅ COMPLETED |
| 5 | E2E Integration & Production Compile | ✅ COMPLETED |
| 6 | Multi-Language Support & Smart Compression | ✅ COMPLETED |
| 7 | Token Budget Manager & Incremental Caching | ✅ COMPLETED |
| 8 | Embedding Semantic Ranker & Telemetry Dashboard | ✅ COMPLETED |
| 9 | Production Hardening & Developer Experience | ✅ COMPLETED |
| 10A | Data Integrity: async writes + import graph concurrency | 🔴 NEXT — BLOCKER |
| 10B | Tokenizer: BPE replacement | 🔴 NEXT — HIGH |
| 10C | Quality gate deduplication | 🔴 NEXT — HIGH |
| 10D | Task classification robustness | 🟡 NEXT — MEDIUM |
| 10E | Savings reporting: simple session token counter | 🟡 NEXT — MEDIUM |
| 10F | Validation corpus credibility | 🟡 NEXT — MEDIUM |
| 10G | Automated test suite (Vitest + CI) | 🔴 NEXT — BLOCKER |
| 10 | Distribution, Adoption & Developer Intelligence | ⏸ DEFERRED — after 10A–10G |
| 11 | Enterprise Features & Team Collaboration | 🟡 PLANNED |
| 12 | Intelligence, Self-Tuning & Advanced Features | 🟡 PLANNED |

---

## 5. Target Metrics After Remediation + Phase 10–12 Completion

| Metric | Phase 9 (Current) | After 10A–10G | Phase 12 Target |
|--------|-------------------|---------------|-----------------|
| Token count accuracy | ±20–30% (char-ratio) | ±3–5% (BPE) | ±3–5% (BPE) |
| Concurrent write safety | ❌ Corrupts ledger | ✅ Atomic async writes | ✅ |
| Import graph concurrency | ❌ Race condition | ✅ Per-request scoped + TTL cache | ✅ |
| Quality gate calls/request | 3× redundant | 1× authoritative | 1× |
| Savings report | Multi-field USD estimate | "X tokens saved this session" | Same + VS Code sidebar |
| Validation corpus diversity | Self-referential (Shanaxon only) | External OSS fixtures added | Broad multi-project |
| Automated tests | None | Vitest unit tests for 5 modules | Full integration suite |
| CI validation | Build only | Build + test | Build + test + coverage |
| Time to first value | ~5 minutes | ~5 minutes | < 60 seconds |
| Enterprise deployable | ❌ No | ✅ (after 10A–10G stabilise) | ✅ Shared cache + audit logs |


---

## ADOPTION PHASES — Lessons from RTK

> RTK (rtk-ai/rtk) reached 85,000 stars with a single adoption loop:
> **Install (1 command) → Value visible immediately → Can't uninstall.**
> Shanaxon's current loop breaks at step 1 (too much setup) and step 2 (savings are invisible).
> These three phases fix both. They ship before Phase 10 distribution work.

---

### 🔴 Phase A1: `shanaxon gain` — Visible Savings Dashboard [HIGHEST PRIORITY]
*Objective: Make every token Shanaxon saved visible in one terminal command. This is the single change most likely to drive retention.*

**Why this is first:**
RTK's `rtk gain` is the hook that makes developers keep it installed. Without a visible savings number, Shanaxon is "probably helping" — with it, it's "saved me $2.54 today." Developers screenshot savings numbers. That's how tools spread.

**What it shows:**
```
shanaxon gain

  Shanaxon savings (all time)
  ─────────────────────────────────────────────────
  Files compressed         : 1,247
  Tokens saved             : 847,320  (BPE cl100k_base)
  Avg reduction per file   : 31.2%
  Est. cost saved          : ~$2.54  (claude-sonnet-4 $3.00/1M)
  ─────────────────────────────────────────────────
  Today                    : 14,820 tokens · 23 files
  This week                : 94,100 tokens · 187 files
  ─────────────────────────────────────────────────
  Top files today:
    src/server.ts           68.3%  medium tier
    src/intelligence/...    71.1%  medium tier
    src/core/parser.ts      44.2%  normal tier
  ─────────────────────────────────────────────────
  Note: Token counts are BPE-estimated. Cost estimate uses
  hardcoded pricing — run `shanaxon gain --model gpt-4o` to change.
```

**What "shanaxon gain" does NOT claim:**
- It does not claim provider-billed savings. Disclaimer is always shown.
- Dollar figure is hidden (shows "—") when pricing is stale (>90 days).
- It never inflates numbers by double-counting.

#### Task A1.1: Add `gain` subcommand to CLI entry point
*   In `src/index.ts`, add `shanaxon gain` as a subcommand.
*   Reads from `telemetry_ledger.json` in the workspace (or `~/.shanaxon/global_ledger.json` if no workspace detected).
*   Flags: `--model <name>` (override pricing model), `--today` (today only), `--week` (last 7 days), `--graph` (ASCII bar chart by day, last 30 days), `--json` (machine-readable output).

#### Task A1.2: Implement `src/cli/gain.ts`
*   `computeGainSummary(ledgerPath, options)` — reads ledger, groups by day, computes totals.
*   `renderGainReport(summary, options)` — formats the terminal output with the separator lines shown above.
*   `renderGainGraph(dailyData)` — ASCII bar chart: one bar per day for the last 30 days, scaled to terminal width.
*   Uses `Tokenizer.countTokens` (BPE) for the totals — the same tokenizer used during compression, so numbers are consistent.
*   Uses `ModelPricingRegistry` with staleness check — shows `~$X.XX` when fresh, `— (pricing stale, run shanaxon gain --model <name>)` when stale.

#### Task A1.3: Wire global ledger path
*   Current ledger is per-workspace. `shanaxon gain` without a workspace should still work.
*   Add optional `globalLedgerPath = ~/.shanaxon/global_ledger.json`.
*   Each MCP server session appends to both the workspace ledger and the global ledger.
*   This means `shanaxon gain` from any terminal always shows all-time savings, not just the current project.

#### Task A1.4: Test
*   Unit tests: `computeGainSummary` with known ledger data produces correct totals.
*   Unit tests: staleness check suppresses dollar figure when model date is stale.
*   Integration test: `shanaxon gain` exits 0 and produces output containing "Tokens saved" even when ledger is empty (graceful zero-state).

---

### 🔴 Phase A2: `shanaxon last` + `shanaxon verify` — Session Transparency [HIGH]
*Objective: Let any developer see exactly what Shanaxon did in their last agent session and verify any compressed file. This is the trust loop — converts skeptics.*

**Why RTK earns trust and Shanaxon doesn't yet:**
RTK shows you every command it touched. `rtk bypass git log` shows the raw output. There's no ambiguity. Shanaxon currently has no equivalent — you have to trust the quality gate worked. `shanaxon verify` makes the black box a glass box.

**What it shows:**
```
shanaxon last

  Last session — 47 mins ago — 12 files processed
  ──────────────────────────────────────────────────────
  src/server.ts                 medium    68%  ↓1,840→589 tokens
  src/intelligence/qualityGate  medium    71%  ↓924→268 tokens
  src/core/parser.ts            normal    12%  ↓601→529 tokens
  src/core/tokenizer.ts         baseline  0%   (too small, served as-is)
  ...8 more files
  ──────────────────────────────────────────────────────
  Total: 847 tokens saved  |  run `shanaxon verify <file>` to inspect any file

shanaxon verify src/server.ts

  File              : src/server.ts
  Compression tier  : medium
  Original tokens   : 1,840  (BPE cl100k_base)
  Served tokens     : 589
  Reduction         : 68.0%

  What was preserved:
    ✓  All 22 exported function/class signatures
    ✓  All 31 import statements
    ✓  All 4 constraint comments (IMPORTANT / CRITICAL)
    ✓  All parameter names

  What was elided:
    ~  Function bodies (110 functions) → replaced with /* ... */
    ~  Inline comments (non-constraint)

  To restore full source in your next agent session:
    Use tool: retrieve_original  hash: 7de55277

  Quality gate score: 0.918  (threshold: 0.800)  ✓ PASSED
```

#### Task A2.1: Session tracking in MCP server
*   Add a `SessionLog` written to `.shanaxon/last_session.json` on each MCP server run.
*   Each entry: `{ filePath, tier, originalTokens, compressedTokens, qualityScore, qualityPassed, retrieveHash, timestamp }`.
*   Written atomically (temp + rename) at session end. Overwrites the previous session log.

#### Task A2.2: Implement `src/cli/last.ts`
*   Reads `.shanaxon/last_session.json`.
*   Renders the table shown above: file, tier, reduction %, token counts.
*   Shows "baseline (too small)", "baseline (economic gate)", "baseline (quality gate fallback)" for non-compressed files — so the developer can see why each file wasn't compressed.
*   Flags: `--json` (machine-readable), `--all` (show all files, not just top 10).

#### Task A2.3: Implement `src/cli/verify.ts`
*   `shanaxon verify <file>` reads the last session log to find that file's entry.
*   Re-runs `evaluateQualityGate` on the stored compressed content vs original to get the signal breakdown.
*   Renders: preserved symbols count, preserved imports count, preserved constraint comments, elided bodies count, quality score, threshold, pass/fail.
*   Shows the retrieve hash so the developer can call `retrieve_original` manually if they want.
*   Flags: `--tier <tier>` (verify at a specific tier instead of what was served), `--json`.

#### Task A2.4: Wire into `src/index.ts`
*   Add `shanaxon last` and `shanaxon verify <file>` as subcommands.
*   Both work without a running MCP server — they read from files only.

#### Task A2.5: Test
*   Unit: session log written correctly after simulated MCP tool calls.
*   Unit: `shanaxon last` renders zero-state correctly ("No session recorded yet. Run your AI agent with Shanaxon active.").
*   Unit: `shanaxon verify` produces correct preserved/elided counts for a known fixture.
*   Integration: full round-trip — MCP call → session log written → `shanaxon last` shows it → `shanaxon verify` matches quality gate score.

---

### 🟡 Phase A3: Zero-Friction `npx shanaxon init` [MEDIUM — Activation]
*Objective: Reduce time from "I heard about Shanaxon" to "it is running in my agent" to under 60 seconds with zero manual JSON editing.*

**Current state:**
`shanaxon init` exists but requires the user to answer questions, understand MCP config format, and manually edit their agent config. Most people drop out before finishing.

**Target state:**
```
npx shanaxon init

  Detecting your setup...
  ✓  Claude Code detected  (~/.claude/settings.json)
  ✓  Workspace: /Users/dev/myproject

  Writing MCP config...
  ✓  Added shanaxon-mcp to Claude Code MCP servers

  Done. Restart Claude Code to activate Shanaxon.

  After your first session, run:
    shanaxon gain     — see how many tokens were saved
    shanaxon last     — see which files were compressed
```

#### Task A3.1: Agent auto-detection
*   Detect Claude Code: check `~/.claude/settings.json` or `$CLAUDE_CONFIG_DIR`.
*   Detect Kiro: check `~/.kiro/settings/mcp.json`.
*   Detect Gemini CLI: check `~/.gemini/settings.json`.
*   Detect Cursor: check `~/.cursor/mcp.json` or `%APPDATA%\Cursor\User\settings.json`.
*   Detect Continue.dev: check `~/.continue/config.json`.
*   If multiple detected: show a numbered list, let the user pick one (single keypress, no long form).
*   If none detected: print the MCP JSON block to paste manually, with agent-specific instructions.

#### Task A3.2: Config writer
*   For each detected agent, write the correct MCP JSON block into the right config file.
*   Read the file first, merge (don't overwrite), handle existing `mcpServers` block.
*   Atomic write (temp + rename). Never corrupt an existing config.
*   Show a diff of what changed: `+ "shanaxon-mcp": { "command": "node", ... }`.

#### Task A3.3: Post-install self-test
*   After writing config, run `node dist/index.js --version` to confirm the binary works.
*   Print ✓ or a clear error message with resolution steps.
*   Link to docs for manual setup if auto-detection fails.

#### Task A3.4: Publish as `shanaxon` on npm
*   Change `name` in `package.json` from `shanaxon-mcp` to `shanaxon`.
*   Verify `npx shanaxon init` works from a clean directory with no prior install.
*   Add `shanaxon-mcp` as a deprecated alias pointing to `shanaxon`.

#### Task A3.5: Test
*   Unit: config writer merges correctly into an existing Claude Code settings file.
*   Unit: config writer does not duplicate the entry if already present.
*   Unit: auto-detection finds the right config file on Windows (PowerShell paths) and Unix.
*   Integration: `npx shanaxon init --dry-run` prints what would be written without writing it.

---

### Phase Completion Summary (Updated with Adoption Phases)

| Phase | Name | Status |
|-------|------|--------|
| 1–9 | Core engine, MCP, middleware, caching, telemetry | ✅ COMPLETED |
| 10A | Data integrity: async writes + import graph concurrency | ✅ COMPLETED |
| 10B | Tokenizer: BPE replacement | ✅ COMPLETED |
| 10C | Quality gate deduplication | ✅ COMPLETED |
| 10D | Task classification robustness | ✅ COMPLETED |
| 10E | Savings reporting: simple session token counter | ✅ COMPLETED |
| 10F | Validation corpus credibility | ✅ COMPLETED |
| 10G | Automated test suite (Vitest + CI) | ✅ COMPLETED |
| A1 | `shanaxon gain` — visible savings dashboard | ✅ COMPLETED |
| A2 | `shanaxon last` + `shanaxon verify` — session transparency | ✅ COMPLETED |
| A3 | Zero-friction `npx shanaxon init` auto-detect + publish | ✅ COMPLETED |
| 10 | Distribution, Adoption & Developer Intelligence (original) | ⏸ DEFERRED |
| 11 | Enterprise Features & Team Collaboration | 🟡 PLANNED |
| 12 | Intelligence, Self-Tuning & Advanced Features | 🟡 PLANNED |

---

### Why this order

**A1 before A2:** Savings visibility is the retention hook. It needs to work even before the trust/verify story is complete. Someone who installs Shanaxon and runs `shanaxon gain` after a week will keep it. Someone who can't see any savings will uninstall.

**A2 before A3:** The verify story answers "should I trust this" before we tell more people to install it. Shipping A3 first means more people install a tool they don't trust. Shipping A2 first means everyone who installs has a way to verify.

**A3 last:** Friction reduction multiplies adoption of whatever exists. If what exists is "gains are invisible and you can't verify what it did," reducing install friction just means more people have a bad first experience. Fix the experience first, then amplify.
