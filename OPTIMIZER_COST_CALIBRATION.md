# SHANAXON OPTIMIZER OVERHEAD CALIBRATION REPORT

## Executive Summary

| Metric | Measured Value |
|---|---|
| Total Optimization Runs | 459 |
| Average Wall-Clock Latency | 2.5 ms |
| Average CPU Execution Time | 3.44 ms |
| Average Memory Delta | 0.2 MB |
| Average Tokens Processed / Task | 1414.7 tokens |
| Processing Throughput | 566,634 tokens/sec |
| Configured Cost Rate | $0.001 / sec |
| Total Optimizer Overhead Spend | $0.001146 |
| Cost Accounting Mode | `estimated` |

---

## Technical Cost Methodology

1. **Configured Rate**: Optimizer overhead uses configured rate of `$0.001/sec` (`SHANAXON_OPTIMIZER_COST_PER_SECOND`).
2. **Cost Mode**: Tagged explicitly as `optimizerCostMode = "estimated"`.
3. **Hardware Independence**: CPU time is tracked separately from wall-clock time to prevent infrastructure variations from distorting financial estimates.

---

## Sample Performance Measurements

| Task ID | Tier | Tokens | Wall-Clock (ms) | CPU (ms) | Memory (MB) | Overhead Cost ($) |
|---|---|---|---|---|---|---|
| TASK_LOCAL_001 | normal | 742 | 25 | 47 | 0.24 | $0.000025 |
| TASK_LOCAL_001 | medium | 742 | 3 | 78 | 0.18 | $0.000003 |
| TASK_LOCAL_001 | aggressive | 742 | 3 | 0 | 0.05 | $0.000003 |
| TASK_LOCAL_002 | normal | 13428 | 36 | 125 | 2.4 | $0.000036 |
| TASK_LOCAL_002 | medium | 13428 | 23 | 32 | 2.75 | $0.000023 |
| TASK_LOCAL_002 | aggressive | 13428 | 10 | 32 | 0.13 | $0.00001 |
| TASK_LOCAL_003 | normal | 678 | 3 | 15 | 0.2 | $0.000003 |
| TASK_LOCAL_003 | medium | 678 | 3 | 0 | 0.22 | $0.000003 |
| TASK_LOCAL_003 | aggressive | 678 | 2 | 31 | 0.04 | $0.000002 |
| TASK_LOCAL_004 | normal | 2275 | 4 | 0 | 0.5 | $0.000004 |
| TASK_LOCAL_004 | medium | 2275 | 4 | 31 | 0.58 | $0.000004 |
| TASK_LOCAL_004 | aggressive | 2275 | 2 | 0 | 0.1 | $0.000002 |
| TASK_LOCAL_005 | normal | 933 | 1 | 0 | 0.22 | $0.000001 |
| TASK_LOCAL_005 | medium | 933 | 2 | 0 | 0.26 | $0.000002 |
| TASK_LOCAL_005 | aggressive | 933 | 1 | 0 | 0.03 | $0.000001 |

---

*Report generated automatically by Shanaxon v6.1.1 OptimizerCalibrator.*
