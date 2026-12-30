# SHANAXON OPTIMIZER OVERHEAD CALIBRATION REPORT

## Executive Summary

| Metric | Measured Value |
|---|---|
| Total Optimization Runs | 441 |
| Average Wall-Clock Latency | 2.98 ms |
| Average CPU Execution Time | 3.89 ms |
| Average Memory Delta | 0.22 MB |
| Average Tokens Processed / Task | 1059.9 tokens |
| Processing Throughput | 355,440 tokens/sec |
| Configured Cost Rate | $0.001 / sec |
| Total Optimizer Overhead Spend | $0.001315 |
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
| TASK_LOCAL_001 | normal | 502 | 6 | 79 | 0.18 | $0.000006 |
| TASK_LOCAL_001 | medium | 502 | 4 | 0 | 0.18 | $0.000004 |
| TASK_LOCAL_001 | aggressive | 502 | 2 | 0 | 0.05 | $0.000002 |
| TASK_LOCAL_002 | normal | 10250 | 36 | 77 | 1.89 | $0.000036 |
| TASK_LOCAL_002 | medium | 10250 | 18 | 16 | 2.74 | $0.000018 |
| TASK_LOCAL_002 | aggressive | 10250 | 7 | 15 | 0.13 | $0.000007 |
| TASK_LOCAL_003 | normal | 502 | 4 | 0 | 0.2 | $0.000004 |
| TASK_LOCAL_003 | medium | 502 | 1 | 0 | 0.22 | $0.000001 |
| TASK_LOCAL_003 | aggressive | 502 | 1 | 0 | 0.04 | $0.000001 |
| TASK_LOCAL_004 | normal | 1531 | 4 | 15 | 0.5 | $0.000004 |
| TASK_LOCAL_004 | medium | 1531 | 4 | 0 | 0.58 | $0.000004 |
| TASK_LOCAL_004 | aggressive | 1531 | 2 | 0 | 0.07 | $0.000002 |
| TASK_LOCAL_005 | normal | 604 | 3 | 0 | 0.22 | $0.000003 |
| TASK_LOCAL_005 | medium | 604 | 3 | 0 | 0.26 | $0.000003 |
| TASK_LOCAL_005 | aggressive | 604 | 3 | 0 | 0.03 | $0.000003 |

---

*Report generated automatically by Shanaxon v6.1.3 OptimizerCalibrator.*
