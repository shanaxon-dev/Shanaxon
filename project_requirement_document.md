# Project Requirement Document (PRD)

## Project Name: Shanaxon — Open-Source Local Context Optimization Layer
## Version: 6.1.1

---

## 1. Executive Summary & Problem Statement

AI coding agents consume large amounts of context by reading full files, repository trees, logs, JSON payloads, and repeated conversation history. Developers on tight token/plan limits hit context windows and rate limits, re-send redundant context, and pay for tokens they do not need.

Shanaxon is a local MCP server (`stdio`) and CLI toolkit that reduces redundant context sent to agents while preserving code structure and remaining reversible. It runs locally, requires no native build toolchain, and defaults to deterministic quality checks.

**Honesty note:** Shanaxon's savings depend on file content, task, and model. Shanaxon reports measured local results and heuristic estimates; it does not claim universal 60–95% reductions or exact provider billing accuracy.

---

## 2. Goals

1. Compress source files and repository maps with AST-aware tiering (`normal`, `medium`, `aggressive`) and regex fallback.
2. Keep compression reversible: compressed outputs carry `[shanaxon:retrieve hash=...]` markers; `retrieve_original` restores exact source, including across sessions.
3. Enforce hard `maxTokenBudget` ceilings on the complete emitted response (headers, framing, markers, omitted placeholders, and receipt footer) after marker injection.
4. Select context using PageRank/importance and optional semantic ranking (BM25 default; optional local ONNX if installed).
5. Protect quality with deterministic quality gates and economic gates that can abstain (`DO NOT OPTIMIZE`) when savings are not worthwhile.
6. Provide context-intelligence helpers: task classification, model policies, critical memory, capability equalization, failure detection, receipts, and telemetry.
7. Support developers with tight budgets: safe `normal` tier, budget escalation, unknown-model token-savings fallback.
8. Provide reproducible local validation and E2E verification with transparent limitations.

---

## 3. Non-Goals

- No cloud service is required; Shanaxon's core compression and evaluation run offline.
- No external LLM judge is used for default quality evaluation.
- No promise of exact BPE/provider token counts; the built-in tokenizer is a local heuristic estimator.
- No claim that validation corpus tasks are pinned upstream open-source repositories; the corpus is local workspace snapshots plus synthetic fixtures.
- The MCP entrypoint is `stdio`; analytics are served separately via the local dashboard.

---

## 4. Functional Requirements

### 4.1 MCP Server (22 Tools)
Expose tools for optimized repository maps, single-file optimization, git diff context, blast radius, workspace reindexing, original retrieval, output/schema/prompt/history compression, critical memory CRUD, task analysis, context equalization, agent failure detection, receipt/report retrieval, and benchmark execution.

### 4.2 Compression Engine
- Tree-Sitter WASM parsing for TypeScript/JavaScript, Python, Go, Rust, Java, C#, with regex fallback.
- Tiered transformations:
  - `normal`: remove license headers, non-essential comments, blank lines, trailing whitespace; preserve docs and configured/safety comment patterns.
  - `medium`: additionally elide control-flow bodies while preserving signatures, types, imports, and top-level statements.
  - `aggressive`: stronger structural reduction; gated by quality checks.
- Deterministic quality gate scoring API surface, symbols, dependencies, signatures, and constraint comments.
- Preflight abstention for small contexts, Pareto candidate selection, and economic gate including overhead/retry costs and unknown-pricing token fallback.

### 4.3 Reversibility & Budgets
- Store original content keyed by hash; inject `[shanaxon:retrieve hash=...]` only after final tier/budget selection.
- Reserve marker overhead inside budget calculations and enforce the cap on the full response using the local heuristic estimator; reject explicit invalid or sub-minimum (`< 4` tokens) budgets. Hard budgets must hold after markers are injected and the response is rendered. Under tight budgets, drop the receipt footer before omitting files.
- Persist retrieve cache to `.shanaxon/retrieve_cache.json` for cross-session retrieval.

### 4.4 Workspace Safety
- Enforce workspace containment using lexical and `realpath` checks.
- Block secret-like paths (`.env*`, keys, certificates, `*secret*`, `*credential*`).
- Respect ignore rules (`.shanaxonignore`/gitignore).

### 4.5 Context Intelligence
- Task classification and model policy tier caps.
- Persistent critical memory in `.shanaxon/memory.json` with recall/list/delete.
- Prompt capability equalization with memory/file signatures/gap warnings.
- Failure detection for retry loops, context exhaustion, missing dependencies, conflicting constraints.
- Optimization receipts and economics ledger in `.shanaxon/`.

### 4.6 CLI & Configuration
- CLI: start MCP stdio server, `init [--yes]`, `benchmark`, `export`, `dashboard`, `--version`, `--help`.
- Configuration: `.shanaxon.json` plus `SHANAXON_*` environment overrides (ENV > file > defaults).

---

## 5. Validation Requirements

- `npm run verify:e2e` must spawn the built MCP stdio server and verify real tool flows (optimized read/map, retrieve markers, exact round-trip, receipts, budgets, output compression, benchmark, cross-session retrieval).
- `npm run verify:benchmark` must execute the deterministic 50-scenario component suite.
- `npm run validate` executes the offline local-corpus validation (200 tasks: local workspace snapshots plus self-contained synthetic fixtures; actual provenance ratios are recorded in the generated corpus/reports).
- `npm run validate:real` executes the provider experiment harness; without an API key it runs in clearly labeled mock mode.
- Reports must label token counts as heuristic estimates, quality evaluation as deterministic/local, evaluation cost as $0, and optimizer overhead as estimated from measured wall-clock at a configured rate.
- No fabricated upstream repository names, commit SHAs, LLM-judge claims, or unconditional accuracy/savings claims in validation reports.

---

## 6. Success Criteria

- `npm run build` succeeds.
- `npm run verify:e2e` passes all checks.
- `npm run verify:benchmark` reports all deterministic scenarios passing.
- Hard token budgets are respected after marker injection.
- Cross-session `retrieve_original` restores exact source.
- Validation reports contain truthful provenance and limitations.
- No secret paths or paths outside the workspace are accessed by file tools.
