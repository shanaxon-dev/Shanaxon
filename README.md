# Shanaxon ⚡
> **Open-Source Local Context Optimization, Intelligence & FinOps Layer for AI Coding Agents**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)](https://nodejs.org/)
[![MCP Spec](https://img.shields.io/badge/MCP-1.0.0-blue.svg)](https://modelcontextprotocol.io/)
[![Release](https://img.shields.io/badge/version-6.1.3-blue.svg)](#)

**Shanaxon** is a local Model Context Protocol (MCP) server (`stdio`) and CLI toolkit that sits between AI coding agents (Claude Code, Claude Desktop, Antigravity, Gemini CLI, OpenCode, Kiro, Continue.dev) and your codebase.

By combining pure-WASM `web-tree-sitter` AST compression, PageRank dependency centrality graphs, BM25 + optional local ONNX hybrid search, deterministic quality gates, and an economic cost-benefit gate, Shanaxon reduces redundant context tokens while protecting critical code structure and preventing negative-savings optimizations.

---

## 🚀 Key Capabilities

* **🌳 Multi-Tier AST Code Compression**: `normal`, `medium`, and `aggressive` AST transformations using Tree-Sitter WASM grammars for TypeScript (`.ts`, `.tsx`), JavaScript (`.js`, `.jsx`), Python (`.py`), Go (`.go`), Rust (`.rs`), Java (`.java`), and C# (`.cs`), with regex fallback.
* **🕸️ PageRank Dependency Centrality & Blast Radius**: AST import graph analysis scores architectural interfaces (`normal` tier) vs leaf utilities (`aggressive` tier) and computes multi-hop forward/reverse impact.
* **🔁 Reversible Compress-Cache-Retrieve (CCR)**: Compressed outputs embed `[shanaxon:retrieve hash=...]` markers so agents can fetch exact uncompressed source on demand via `retrieve_original`.
* **🧠 v6.0 Context Intelligence Engine**: Deterministic task classification (`analyze_task`), model-policy tier caps (`modelPolicy`), persistent architectural memory (`store_critical_memory` / `recall_critical_memory`), prompt capability equalization (`equalize_context`), multi-signal retention `QualityGate`, and agent failure-loop detection (`detect_agent_failure`).
* **💰 v6.1 Economic Gate & Unified FinOps**: Preflight abstention (`shouldAttemptOptimization`), Pareto tier selection (`evaluateParetoTradeoff`), and net-savings gating (`evaluateEconomicGate`) backed by a unified `ModelPricingRegistry` and a language-aware heuristic token estimator (`Tokenizer`). Token counts and cost figures are local estimates, not provider-billed usage.
* **⚡ SHA-256 Content-Hash AST Cache & Hybrid Search**: Persistent `.shanaxon/cache.json` with SHA-256 invalidation plus BM25 ranking (and optional local ONNX `Xenova/all-MiniLM-L6-v2` if `@xenova/transformers` is installed).
* **🛡️ Workspace Containment & Secret Guardrails**: Enforces lexical + symlink `realpath` containment inside workspace roots and blocks `.env*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa`, `id_ed25519`, `*secret*`, and `*credential*` paths.
* **💻 Standalone CLI Workflows (v6.1.3)**: `shanaxon read`, `map`, `pack`, `impact`, `restore`, and `report` reuse the same local AST engine, hard budgets, dependency graph, retrieve cache, telemetry, and guardrails without requiring an MCP-enabled editor.
* **🐍 Python Dependency Resolution**: The import graph resolves Python bare-module imports (for example `from compare_baselines import ...`) by unique workspace path suffix, as well as package-relative imports (`from . import helper`), so `get_blast_radius` and `shanaxon impact` show real reverse dependencies across Python projects.

---

## 🎯 Built for Tight Token Budgets

If you keep hitting plan limits, rate limits, or context-window ceilings:

* **Safe `normal` tier**: strips license headers, non-essential comments, blank lines, and trailing whitespace while preserving code, doc comments, configured patterns (`TODO`, `FIXME`, etc.), and safety comments (`IMPORTANT`, `CRITICAL`, `DO NOT`, `MUST`, `WARNING`, `SECURITY`). Savings are file-dependent and usually modest on code-heavy files.
* **`medium` tier**: additionally elides control-flow (`if`/`for`/`while`/`try`/`switch`) block bodies while keeping function signatures, types, imports, and top-level statements. Savings vary widely by file; for example, the included MCP E2E sample reduces from ~856 to ~618 estimated tokens (~28%) and remains syntactically parseable. Measure on your own files with `npm run benchmark`.
* **Reversible by design**: medium/aggressive outputs include a `[shanaxon:retrieve hash=...]` marker so the agent can call `retrieve_original` at any time to fetch the exact uncompressed source.
* **Hard budgets**: pass `maxTokenBudget` (or set `SHANAXON_MAX_BUDGET`) to automatically escalate tiers and keep the complete emitted response within the cap. The cap is measured with the same local heuristic tokenizer and includes headers, framing, retrieve markers, omitted placeholders, and the receipt footer when it fits. Under very tight budgets the receipt footer is dropped before files are omitted or reduced to a minimal placeholder. Explicit invalid or too-small budgets (minimum `4` tokens) return an error instead of being ignored.
* **Unknown models still work**: if your model/plan is not in the pricing registry, Shanaxon falls back to token-savings economics instead of refusing to optimize.
* **Safe defaults for editing agents**: `medium` is the default compression tier as of v6.1.2. Use `normal` for files you are about to edit or when exact control flow matters, `medium` for general exploration, and `aggressive` only when token pressure is high and you are willing to retrieve omitted details.
* **Quality gate**: every optimization is scored on API-surface retention, full identifier retention, import/dependency retention, signature-parameter retention, and constraint comments. Unsafe elisions are rejected automatically.

---

## 🤖 Agent Workflow Guidance (Codex, Claude Code, and other MCP agents)

Shanaxon is strongest as a **dependency navigation and reversible targeted-read tool**, not as a reason to map the whole repository for every task.

Recommended workflow:

1. **Localized bug fix or small edit** — start with `get_blast_radius` and `get_file_diff_context`; then call `read_optimized_file` only for the files you will modify or inspect. Use `normal` for files being edited and `medium` for general exploration. Do not call `fetch_optimized_repository_map` on the whole repository unless the relevant files are unknown.
2. **Unknown area of a large codebase** — call `fetch_optimized_repository_map` on the most specific `directoryPath` you can (for example `src/billing`, not `.`). Reuse the returned map across follow-up questions.
3. **Budget-limited maps** — if the receipt shows omitted files, the map includes an actionable hint. Narrow `directoryPath` or raise `maxTokenBudget` instead of repeating the same whole-repository request. Do not request the same map twice.
4. **Missing details** — call `retrieve_original` only when the compressed output omits exact logic you need. It restores the complete file, so very large responses can still be expensive; prefer `normal` tier or targeted reads for files you plan to patch.
5. **Low token pressure** — `normal` or `medium` avoids extra retrieval calls; `aggressive` trades detail for size and should be an explicit choice.

Suggested `AGENTS.md` / system-prompt snippet for agents using Shanaxon:

```text
For localized changes, use Shanaxon get_blast_radius + get_file_diff_context + targeted read_optimized_file (normal tier for edited files).
Map only the relevant directory; reuse existing maps and do not re-request a map because files were omitted.
If a map omits files, narrow directoryPath or raise maxTokenBudget.
Use retrieve_original only when exact omitted logic is required.
Treat Shanaxon savings numbers as local heuristic estimates, not verified total conversation-token savings.
```

### Measuring Real Savings Honestly

Shanaxon receipts, telemetry, and the savings dashboard report **estimated tokens** from a local char-ratio heuristic tokenizer and configured pricing tables. They measure sizes of emitted tool outputs, **not** your provider invoice and **not** total conversation token consumption (which also includes the agent's own reasoning, retries, map reuse, and retrieval calls). To evaluate real savings, compare actual client/provider token usage for the same task with and without Shanaxon, including any extra tool calls needed after compression.

---

## 📦 Quickstart

### 1. Initialize in your repository
Run the setup wizard in your project root (or pass `--yes` for non-interactive defaults):
```bash
npx shanaxon-mcp init
# or non-interactive:
npx shanaxon-mcp init --yes
```
This creates `.shanaxon.json` with v6.1 intelligence and economics defaults and registers Shanaxon in `.mcp/config.json`, `.gemini/mcp.json`, and your OS Claude Desktop config.

### 2. Connect to your AI Agent (`stdio` MCP Transport)

#### 🤖 Claude Code / Claude Desktop (`.mcp/config.json` or `claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "Shanaxon": {
      "command": "npx",
      "args": ["-y", "shanaxon-mcp"]
    }
  }
}
```

#### 🌌 Antigravity / Gemini IDE (`.gemini/mcp.json`)
```json
{
  "mcpServers": {
    "Shanaxon": {
      "command": "npx",
      "args": ["-y", "shanaxon-mcp"]
    }
  }
}
```

> **Note:** Shanaxon operates as a `stdio` JSON-RPC MCP server. Standalone HTTP analytics are served separately via `Shanaxon dashboard` (default port `3333`); `--transport http` is not implemented in the MCP entrypoint.

---

## 💻 CLI Reference

| Command | Description |
|---|---|
| `shanaxon` | Starts the MCP server over `stdio` (default for IDE/agent clients). |
| `shanaxon init [--yes \| -y]` | Generates `.shanaxon.json` and registers workspace/IDE MCP configs. |
| `shanaxon read <file> [options]` | Compresses one file for an LLM (works without an MCP client). |
| `shanaxon map [dir] [options]` | Compresses a directory map, ranked by dependency importance (default: current directory). |
| `shanaxon pack <paths...> [options]` | Packs files or directories into one compressed context bundle. |
| `shanaxon impact <file> [--hops N] [--json]` | Shows forward and reverse dependency blast radius for a file. |
| `shanaxon restore <hash> [--out <file>] [--json]` | Restores original source from a `[shanaxon:retrieve hash=...]` marker. |
| `shanaxon report [--last N] [--json]` | Shows local telemetry savings with a recent per-operation breakdown. |
| `shanaxon benchmark` | Benchmarks multi-tier AST compression against `./src` in the current workspace. |
| `shanaxon export [--format json\|csv] [--out <file>]` | Exports `telemetry_ledger.json` to JSON or CSV. |
| `shanaxon dashboard [--port 3333]` | Starts the local web analytics dashboard (`http://localhost:3333`). |
| `shanaxon --version \| -v` | Prints the installed version and exits. |
| `shanaxon --help \| -h` | Displays CLI usage help (including standalone workflows) and exits. |

### 🧰 Standalone CLI Workflows (No MCP-Enabled Editor Needed)

These commands run the same local optimizer directly in your terminal, CI script, or shell alias — useful for editors and tools that do not support MCP:

```bash
# Compress a single file for pasting into an LLM (prints a context receipt footer)
npx shanaxon-mcp read src/billing/calculator.ts --tier normal

# Write a budget-limited, ranked repository map to a file inside the workspace
npx shanaxon-mcp map src --tier medium --budget 4000 --out context-map.txt

# Pack several files or a directory into one compressed context bundle
npx shanaxon-mcp pack src/billing src/types --tier medium --out bundle.txt

# Inspect dependency blast radius before editing (Python bare imports supported)
npx shanaxon-mcp impact src/billing/calculator.ts --hops 2 --json

# Restore exact original source from a retrieve marker hash
npx shanaxon-mcp restore 19bddc51 --out restored.ts

# Show the latest operations with per-file tier, token estimate, savings, and latency
npx shanaxon-mcp report --last 10
```

Shared workflow options:

| Option | Description |
|---|---|
| `--root <dir>` | Run against another repository without changing directory. |
| `--tier normal\|medium\|aggressive` | Compression tier (defaults to `.shanaxon.json`, usually `medium`; use `normal` for files you will edit). |
| `--budget <tokens>` | Hard cap for emitted output (minimum `4`), enforced with the same local heuristic estimator as the MCP tools. |
| `--out <file>` | Write output inside the workspace (`-` means stdout). Paths outside the workspace or to sensitive files are rejected. |
| `--json` | Emit structured JSON metadata/content. |
| `--raw` | Emit original uncompressed content. |
| `--no-footer` | Omit the context receipt footer. |
| `--help`, `-h` | Show per-command help. |

**Workspace root & git behavior:** `shanaxon` resolves paths and loads `.shanaxon.json` relative to the current working directory (or `--root <dir>`). Run it from your repository root, or pass `--root`, so containment guardrails accept the intended files. Git-aware tiering (`gitAwareTiers`) and `get_file_diff_context` inspect the repository at that root; outside a git repo they fall back gracefully rather than failing. Telemetry from CLI and MCP sessions shares `telemetry_ledger.json`, and retrieve markers share `.shanaxon/retrieve_cache.json` in the same workspace root.

---

## 🛠️ MCP Tools Reference (22 Tools)

### Context Optimization & Repository Analysis
| MCP Tool | Description | Key Parameters |
|---|---|---|
| `fetch_optimized_repository_map` | Crawls a workspace directory, scores PageRank & context importance, enforces token budgets, and applies the v6.1 economic gate. | `directoryPath`, `level`, `maxTokenBudget`, `semanticQuery`, `activePrompt` |
| `read_optimized_file` | Reads and optimizes a single source file with AST compression, quality gate, economic gate, and CCR marker injection. | `filePath`, `compressionTier`, `maxTokenBudget` |
| `get_file_diff_context` | Extracts uncommitted git diff hunks with configurable context lines. | `filePath`, `contextLines` |
| `get_blast_radius` | Computes N-hop forward and reverse dependency impact for changing a file. | `filePath`, `maxHops` |
| `reindex_workspace` | Crawls workspace files, rebuilds the AST import graph, and warms `.shanaxon/cache.json`. | *None* |
| `retrieve_original` | Restores original uncompressed source from a `[shanaxon:retrieve hash=...]` marker. | `hash` |

### Prompt, Schema & Output Compression
| MCP Tool | Description | Key Parameters |
|---|---|---|
| `compress_output` | Content-type-aware compression for JSON payloads, build logs, terminal dumps, and stack traces. | `content` |
| `prune_chat_history` | Collapses old stack traces and long terminal dumps outside recent turns. | `messages`, `maxTurns` |
| `stabilize_prompt` | Relocates volatile timestamps, UUIDs, hashes, and PIDs to the prompt suffix for KV-cache prefix reuse. | `prompt` |
| `get_terse_system_prompt` | Returns `minimal`, `compact`, or `standard` conciseness directives. | `level` |
| `compress_mcp_schemas` | Shortens MCP tool descriptions and flattens nested JSON Schema definitions. | `schemas` |

### v6.0 Context Intelligence, Memory & Receipts
| MCP Tool | Description | Key Parameters |
|---|---|---|
| `analyze_task` | Classifies a prompt into a `TaskProfile` and resolves `ModelPolicy` tier limits. | `prompt`, `modelName` |
| `store_critical_memory` | Persists architectural decisions, constraints, dependencies, or gotchas in `.shanaxon/memory.json`. | `category`, `title`, `content`, `priority`, `tags` |
| `recall_critical_memory` | Recalls relevant critical memories with staleness and contradiction detection. | `query`, `category`, `limit` |
| `list_critical_memory` | Lists stored critical memories, optionally filtered by category. | `category` |
| `delete_critical_memory` | Deletes a critical memory entry by ID. | `id` |
| `equalize_context` | Enriches brief prompts with recalled memories, verified file signatures, and context-gap warnings. | `prompt` |
| `detect_agent_failure` | Detects retry loops, context exhaustion, missing-dependency errors, and conflicting constraints. | `history` |
| `get_token_savings_report` | Renders an ASCII telemetry ledger summary with `ModelPricingRegistry` cost estimates and a recent per-operation breakdown. | *None* |
| `get_context_receipt` | Returns the session audit summary of all file/map context receipts. | *None* |
| `get_optimization_receipt` | Returns the latest v6.1 `OptimizationReceipt` (tokens, quality score, and net economics). | *None* |
| `run_benchmark` | Executes the 50-scenario deterministic intelligence & economics benchmark suite. | *None* |

---

## ⚙️ Configuration (`.shanaxon.json` & `SHANAXON_*` Env Vars)

```json
{
  "defaultTier": "medium",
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

### Environment Variable Overrides
- **Compression & Caching**: `SHANAXON_DEFAULT_TIER`, `SHANAXON_MAX_BUDGET`, `SHANAXON_SHOW_INLINE_SUMMARY`, `SHANAXON_SEMANTIC_RANKING`, `SHANAXON_GIT_AWARE_TIERS`, `SHANAXON_USAGE_LEARNING`, `SHANAXON_CACHE_STRATEGY`, `SHANAXON_CACHE_PATH`
- **Intelligence & Tenancy**: `SHANAXON_ACTIVE_MODEL`, `SHANAXON_PRICING_MODEL`, `SHANAXON_INTELLIGENCE_PIPELINE`, `SHANAXON_CAPABILITY_EQUALIZATION`, `SHANAXON_CRITICAL_MEMORY`, `SHANAXON_QUALITY_GATE`, `SHANAXON_MEMORY_PATH`, `SHANAXON_TENANT_ID`, `SHANAXON_ORG_ID`
- **Economics Gate**: `SHANAXON_ECONOMICS_ENABLED`, `SHANAXON_MIN_SAVINGS_USD`, `SHANAXON_MIN_SAVINGS_PCT`, `SHANAXON_QUALITY_FLOOR`, `SHANAXON_OPTIMIZER_COST_PER_SECOND`

---

## 🛠️ Development & Verification

```bash
npm install
npm run build
npm --prefix vscode-extension run build

# Real MCP stdio E2E and comprehensive real-world MCP verification (build first; spawns dist/index.js)
npm run verify:e2e
npm run verify:real-world

# Deterministic 50-scenario component suite
npm run verify:benchmark

# Run core verification suites
npx ts-node src/core/verify_phase14.ts
npx ts-node src/core/verify_budget.ts
npx ts-node src/core/verify_phase10.ts
node dist/core/verify_server.js

# Run offline local-corpus validation (local snapshots + synthetic fixtures)
npm run validate

# Run provider experiment harness (mock mode when no API key is configured)
npm run validate:real
```

### Validation Notes & Limitations

- Token counts use Shanaxon's local char-ratio heuristic estimator, not a BPE tokenizer or provider usage headers. `maxTokenBudget` is enforced against that same estimator for the full emitted response, so real provider token counts may differ.
- The offline validation corpus consists of local workspace snapshots and self-contained synthetic fixtures; no upstream repositories are cloned or pinned.
- Quality checks are deterministic AST/structural gates plus an optional local rule-based proxy; no external LLM judge is called and evaluation API cost is $0.
- Cost figures are local pricing-table estimates including a configurable optimizer overhead rate, not provider invoices.
- Receipts and dashboards explicitly label counts as local heuristic estimates. Internal receipt savings are not verified reductions in total conversation token consumption; compare actual client/provider usage for real-world measurement.

---

## 📄 License

Distributed under the MIT License. See [LICENSE](LICENSE) for more information.
