# Active Session State & Memory Log (memory.md)

## Project Name: Shanaxon — Open-Source Local Context Optimization Layer
## Version: 6.1.1
## Last Updated: 2026-12-20

## Status

Phase 1 (reliable real MCP stdio E2E verification + integration tests) and Phase 2
(validation/docs honesty fixes) are implemented on branch `fix/token-budget-reliability`.

## Current Engineering Snapshot

- Branch: `fix/token-budget-reliability`
- MCP surface: 22 tools over `stdio` JSON-RPC (`src/server.ts`)
- Build: `npm run build`
- Real MCP E2E: `npm run verify:e2e` (spawns compiled `dist/index.js`; 19 assertions)
- Deterministic suite: `npm run verify:benchmark` / `run_benchmark` (50 scenarios)
- Offline local-corpus validation: `npm run validate`
- Provider experiment harness: `npm run validate:real` (mock mode when no API key is configured)

## Recent Changes

- Retrieve markers reserve token overhead inside hard budgets; markers are injected only after final tier/budget selection; retrieve cache is flushed before responses; cross-session retrieval works via `.shanaxon/retrieve_cache.json`.
- Validation corpus relabeled honestly as local workspace snapshots + synthetic fixtures (`validation/corpus/corpus_v1.json` v1.1.0); no fake upstream repos/SHAs.
- Simulated "LLM judge" replaced with an optional local rule-based heuristic proxy (`SHANAXON_ENABLE_HEURISTIC_PROXY=true`), zero external API cost.
- Token estimator comparison explicitly labels both sides as local heuristics with no external ground-truth tokenizer.
- Optimizer overhead calibration now measures the actual `engine.compress` call; validation uses baseline output tokens instead of shrinking output estimates.
- Tokenizer relabeled as a language-aware char-ratio heuristic (not BPE/cl100k/o200k).
- Docs/reports updated with measured language and limitations; stale tool counts/versions/paths corrected (22 tools, v6.1.1, `.shanaxon*`, `SHANAXON_*`).

## Blueprint Documents

| Document | Purpose |
|---|---|
| `architecture.md` | Current architecture, tool surface, configuration, validation limits |
| `project_requirement_document.md` | Current PRD and success criteria |
| `OPTIMIZER_TECHNICAL_HANDOFF.md` | Technical handoff and module map |
| `OPTIMIZER_CONTEXT.json` | Machine-readable project context |
| `V6_1_CLAIM_EVIDENCE_MATRIX.md` | Claim-to-evidence matrix with explicit limitations |

## Reminder for Updating Agents

Keep validation/docs claims limited to what the current scripts actually measure. Re-run `npm run build`, `npm run verify:e2e`, `npm run verify:benchmark`, and `npm run validate` after relevant changes, and update this file with the outcome.
