# Shanaxon

> Local context compression for AI coding agents. Fits more of your codebase into every request. Stays on your machine.

[![npm](https://img.shields.io/npm/v/shanaxon.svg)](https://www.npmjs.com/package/shanaxon)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)](https://nodejs.org/)

---

## Install

```bash
npx shanaxon init
```

That's it. Shanaxon detects which AI agent you have installed (Claude Code, Kiro, Gemini CLI, Cursor, Continue.dev), writes the MCP config block into the right file, and tells you to restart your agent. Under 60 seconds, no manual JSON editing.

---

## What it does

When your AI agent reads a source file, Shanaxon compresses it first using Tree-Sitter AST parsing:

- **Normal tier** — strips comments, blank lines, license headers. All code stays intact.
- **Medium tier** — additionally collapses `if`/`for`/`while`/`try` block bodies to `/* ... */` while keeping all function signatures, types, and imports.
- **Aggressive tier** — also collapses function/method bodies.

An economic gate decides which tier (or no compression) makes sense for each file. If compression would drop something critical — an exported function signature, an import, a constraint comment marked `IMPORTANT` or `CRITICAL` — a quality gate rejects it and falls back to a safer tier automatically.

Every compressed file gets a `[shanaxon:retrieve hash=...]` marker. If the agent needs the full source it calls `retrieve_original` and gets it back exactly, including across sessions.

**Nothing leaves your machine.** No cloud, no account, no API key.

---

## See what it saved

After running your agent for a session:

```
shanaxon gain
```

```
  Shanaxon savings (all time)
  ───────────────────────────────────────────────────
  Files compressed  : 1,247
  Tokens saved      : 847,320  (avg 31.2% per file)
  Est. cost saved   : ~$2.54  (claude-sonnet-4 $3.00/1M)
  ───────────────────────────────────────────────────
  Today             : 14,820 tokens · 23 files
  This week         : 94,100 tokens · 187 files
  ───────────────────────────────────────────────────
  Top files today:
    src/server.ts              68.3%  medium tier
    src/intelligence/...       71.1%  medium tier
    src/core/parser.ts         44.2%  normal tier
  ───────────────────────────────────────────────────
  Token counts: BPE (cl100k_base). Cost estimate uses
  hardcoded pricing — not provider-billed usage.
```

Add `--model gpt-4o` to show cost estimate for a different model. Add `--graph` for a 30-day ASCII bar chart.

---

## See exactly what happened

```
shanaxon last
```

Shows every file from the last agent session — compression tier, reduction %, and why any file was served uncompressed (too small, no savings, quality gate fallback).

```
shanaxon verify src/server.ts
```

```
  ────────────────────────────────────────────────────
  shanaxon verify — src/server.ts
  ────────────────────────────────────────────────────
  Compression tier  : medium
  Original tokens   : 1,840
  Served tokens     : 589
  Reduction         : 68.0%
  ────────────────────────────────────────────────────
  What was preserved:
    ✓  22/22 exported symbols
    ✓  31/31 import statements
    ✓  Function signatures  (score: 97%)
    ✓  Constraint comments (IMPORTANT/CRITICAL/MUST)
  ────────────────────────────────────────────────────
  What was elided:
    ~  110 function bodies → replaced with /* ... */
    ~  18 inline comments (non-constraint)
  ────────────────────────────────────────────────────
  Quality gate score: 0.9184  (threshold: 0.800)  ✓ PASSED
```

This is the glass-box view. No black box — you can inspect any file that was compressed.

---

## Works with

| Agent | Setup |
|---|---|
| Claude Code | `npx shanaxon init` auto-detects and writes `~/.claude/settings.json` |
| Kiro | Writes `~/.kiro/settings/mcp.json` |
| Gemini CLI | Writes `~/.gemini/settings.json` |
| Cursor | Writes the Cursor user settings file |
| Continue.dev | Writes `~/.continue/config.json` |
| Claude Desktop | Writes OS-specific Claude Desktop config |
| Any MCP client | Manual JSON block below |

**Manual config (any agent that supports MCP):**

```json
{
  "mcpServers": {
    "shanaxon": {
      "command": "npx",
      "args": ["-y", "shanaxon"]
    }
  }
}
```

---

## CLI reference

| Command | What it does |
|---|---|
| `shanaxon init` | Auto-detect agents, write MCP config, done |
| `shanaxon gain` | Show tokens saved and cost estimate |
| `shanaxon last` | Show which files were compressed in the last session |
| `shanaxon verify <file>` | Inspect exactly what was preserved and elided |
| `shanaxon read <file>` | Compress a file directly in your terminal |
| `shanaxon map [dir]` | Compress a directory map ranked by dependency importance |
| `shanaxon pack <paths...>` | Bundle files into one compressed context file |
| `shanaxon impact <file>` | Show forward/reverse dependency blast radius |
| `shanaxon restore <hash>` | Restore original from a retrieve marker |
| `shanaxon report` | Telemetry breakdown with per-operation detail |
| `shanaxon --version` | Print version |

---

## MCP tools (22 total)

### Context compression
| Tool | Description |
|---|---|
| `fetch_optimized_repository_map` | Compressed directory map with PageRank ranking and hard token budget |
| `read_optimized_file` | Single file compression with quality gate and economic gate |
| `get_file_diff_context` | Uncommitted git diff with configurable context lines |
| `get_blast_radius` | N-hop forward and reverse dependency impact |
| `reindex_workspace` | Rebuild the AST import graph and warm the cache |
| `retrieve_original` | Restore exact original source from a retrieve marker |

### Output and prompt compression
| Tool | Description |
|---|---|
| `compress_output` | Compress JSON, build logs, stack traces, terminal dumps |
| `prune_chat_history` | Collapse old stack traces outside recent turns |
| `stabilize_prompt` | Move volatile values to prompt suffix for KV-cache reuse |
| `get_terse_system_prompt` | Conciseness directives (minimal / compact / standard) |
| `compress_mcp_schemas` | Shorten tool descriptions and flatten nested schemas |

### Context intelligence
| Tool | Description |
|---|---|
| `analyze_task` | Classify prompt into task type and resolve model policy tier limits |
| `store_critical_memory` | Persist architectural decisions across sessions |
| `recall_critical_memory` | Recall relevant memories with staleness detection |
| `list_critical_memory` | List stored memories |
| `delete_critical_memory` | Delete a memory entry |
| `equalize_context` | Enrich brief prompts with recalled memories and context gap warnings |
| `detect_agent_failure` | Detect retry loops, context exhaustion, conflicting constraints |
| `get_token_savings_report` | Session savings banner + telemetry dashboard |
| `get_context_receipt` | Session audit of all file and map context receipts |
| `get_optimization_receipt` | Latest optimization receipt (tokens, quality, economics) |
| `run_benchmark` | 50-scenario deterministic benchmark suite |

---

## Configuration

Shanaxon writes `.shanaxon.json` to your project root on `shanaxon init`. Key options:

```json
{
  "defaultTier": "medium",
  "activeModel": "claude-sonnet-4",
  "pricingModel": "claude-sonnet-4",
  "enableQualityGate": true,
  "qualityGateMinRetention": 0.80,
  "economics": {
    "enabled": true,
    "minimumSavingsPercent": 2.0,
    "qualityFloor": 0.80
  },
  "alwaysInclude": ["src/types/**/*.ts"],
  "preserveCommentPatterns": ["TODO", "FIXME", "@api"]
}
```

Environment variable overrides: `SHANAXON_DEFAULT_TIER`, `SHANAXON_MAX_BUDGET`, `SHANAXON_ACTIVE_MODEL`, `SHANAXON_PRICING_MODEL`, `SHANAXON_ECONOMICS_ENABLED`, `SHANAXON_QUALITY_GATE`, `SHANAXON_TENANT_ID`.

---

## Honest limitations

**Token counts are BPE estimates, not provider invoices.** `shanaxon gain` uses cl100k_base BPE counts (falling back to a char-ratio heuristic when unavailable) and hardcoded pricing tables. Your actual provider bill will differ.

**Medium and aggressive tiers remove information.** The quality gate catches structural regressions (dropped exports, imports, signatures). It does not catch semantic regressions. If your agent needs to understand what's inside a function body, use `normal` tier for that file or call `retrieve_original`.

**The validation corpus is mostly our own code.** The 74% task success rate and quality numbers are measured on Shanaxon's own source files plus 30 external OSS fixtures. Numbers on your project may differ.

---

## Development

```bash
npm install
npm run build
npm test                  # 170 unit + integration tests
npm run verify:e2e        # 24 MCP stdio E2E checks
npm run verify:real-world # 123 real-world hardening checks
npm run validate          # 173-task economic + quality validation
```

---

## License

MIT. See [LICENSE](LICENSE).
