# Active Session State & Memory Log (memory.md)

## Project Name: Shanaxon — Open-Source Local Context Optimization Layer
## Version: 6.1.1
## Last Updated: 2026-12-20

## Status

Phase 1 (reliable real MCP stdio E2E verification + integration tests), Phase 2
(validation/docs honesty fixes), and Phase 3 (full-response hard `maxTokenBudget`
enforcement + tight/invalid budget handling) are implemented on branch
`fix/token-budget-reliability`.

## Current Engineering Snapshot

- Branch: `fix/token-budget-reliability`
- MCP surface: 22 tools over `stdio` JSON-RPC (`src/server.ts`)
- Build: `npm run build`
- Real MCP E2E: `npm run verify:e2e` (spawns compiled `dist/index.js`; 24 assertions)
- Deterministic suite: `npm run verify:benchmark` / `run_benchmark` (50 scenarios)
- Offline local-corpus validation: `npm run validate`
- Provider experiment harness: `npm run validate:real` (mock mode when no API key is configured)
- CI: `.github/workflows/ci.yml` runs build, real MCP stdio E2E, workspace benchmark, and offline local-corpus validation on `main` pushes and pull requests

## Recent Changes

- Phase 3: `maxTokenBudget` now caps the complete emitted response using the local heuristic estimator (`src/core/responseBudget.ts`). Receipt `Budget Utilization` reflects full response tokens when a footer is present. Tight budgets drop the receipt footer before omitting files; last resort is `[omitted]`/empty. Explicit invalid or `< 4` budgets return an MCP error. E2E covers normal/tight/tiny/invalid budgets and marker-preserving map trimming.
- Retrieve markers reserve token overhead inside hard budgets; markers are injected only after final tier/budget selection; retrieve cache is flushed before responses; cross-session retrieval works via `.shanaxon/retrieve_cache.json`.
- Validation corpus relabeled honestly as local workspace snapshots + synthetic fixtures (`validation/corpus/corpus_v1.json` v1.1.0); no fake upstream repos/SHAs.
- Simulated "LLM judge" replaced with an optional local rule-based heuristic proxy (`SHANAXON_ENABLE_HEURISTIC_PROXY=true`), zero external API cost.
- Token estimator comparison explicitly labels both sides as local heuristics with no external ground-truth tokenizer.
- Optimizer overhead calibration now measures the actual `engine.compress` call; validation uses baseline output tokens instead of shrinking output estimates.
- Tokenizer relabeled as a language-aware char-ratio heuristic (not BPE/cl100k/o200k).
- Docs/reports updated with measured language and limitations; stale tool counts/versions/paths corrected (22 tools, v6.1.1, `.shanaxon*`, `SHANAXON_*`).
- Phase 3 verification (local): `npm run build` passed; `npm run verify:e2e` 24/24; `run_benchmark` inside E2E 50/50; `npm run verify:benchmark` completed over 95 workspace files; `npm run validate` 200 tasks (94 local, 106 synthetic), 0 false optimizations.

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
