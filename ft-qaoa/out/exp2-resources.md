# Experiment 2 — Fault-tolerance resource estimates for deep QAOA

Heuristic estimator; every constant lives in `FtAssumptions` and is swept here,
nothing is hidden. Regenerate with `npm run exp:resources`.

## Scenario-specific code selection (smallest-qubit feasible choice: surface d-search vs gross [[144,12,12]])

Syndrome durations and mean factory capacity use exact upward integer ceilings; neither certifies finite inventory or gate-level T supply.
Each factory scenario re-optimizes all 16 catalog routes. JSON records the feasible qubit-time Pareto front; minimizing qubits alone may increase wall time.

| L | p | code | d | blocks | total phys qubits | wall time | T gates | factory scenario | factories | eps_total | budget | Pareto routes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 12 | 8 | gross-bb-144-12-12 | 12 | 1 | 5,288 | 5.76 ms | 30,720 | optimistic-100ns | 1 | 6.99e-4 | OK | 1 |
| 12 | 8 | surface-d31 | 31 | 12 | 128,052 | 14.88 ms | 30,720 | moderate-10us | 21 | 3.12e-8 | OK | 11 |
| 12 | 8 | surface-d31 | 31 | 12 | 1,511,052 | 14.88 ms | 30,720 | conservative-60us | 124 | 3.12e-8 | OK | 11 |
| 12 | 100 | gross-bb-144-12-12 | 12 | 1 | 5,288 | 72.00 ms | 384,000 | optimistic-100ns | 1 | 0.009 | OK | 1 |
| 12 | 100 | surface-d31 | 31 | 12 | 128,052 | 186.00 ms | 384,000 | moderate-10us | 21 | 3.91e-7 | OK | 10 |
| 12 | 100 | surface-d31 | 31 | 12 | 1,511,052 | 186.00 ms | 384,000 | conservative-60us | 124 | 3.91e-7 | OK | 10 |
| 12 | 128 | surface-d15 | 15 | 12 | 10,388 | 115.20 ms | 491,520 | optimistic-100ns | 1 | 0.007 | OK | 1 |
| 12 | 128 | surface-d31 | 31 | 12 | 128,052 | 238.08 ms | 491,520 | moderate-10us | 21 | 5.00e-7 | OK | 9 |
| 12 | 128 | surface-d31 | 31 | 12 | 1,511,052 | 238.08 ms | 491,520 | conservative-60us | 124 | 5.00e-7 | OK | 9 |
| 12 | 256 | surface-d17 | 17 | 12 | 11,924 | 261.12 ms | 983,040 | optimistic-100ns | 1 | 0.003 | OK | 1 |
| 12 | 256 | surface-d31 | 31 | 12 | 128,052 | 476.16 ms | 983,040 | moderate-10us | 21 | 1.00e-6 | OK | 8 |
| 12 | 256 | surface-d31 | 31 | 12 | 1,511,052 | 476.16 ms | 983,040 | conservative-60us | 124 | 1.00e-6 | OK | 8 |
| 54 | 8 | gross-bb-144-12-12 | 12 | 5 | 6,440 | 25.92 ms | 138,240 | optimistic-100ns | 1 | 0.003 | OK | 1 |
| 54 | 8 | surface-d23 | 23 | 54 | 197,078 | 49.68 ms | 138,240 | moderate-10us | 28 | 2.42e-6 | OK | 6 |
| 54 | 8 | surface-d31 | 31 | 54 | 1,591,734 | 66.96 ms | 138,240 | conservative-60us | 124 | 1.41e-7 | OK | 10 |
| 54 | 100 | surface-d17 | 17 | 54 | 36,158 | 459.00 ms | 1,728,000 | optimistic-100ns | 1 | 0.005 | OK | 1 |
| 54 | 100 | surface-d23 | 23 | 54 | 197,078 | 621.00 ms | 1,728,000 | moderate-10us | 28 | 3.03e-5 | OK | 4 |
| 54 | 100 | surface-d31 | 31 | 54 | 1,591,734 | 837.00 ms | 1,728,000 | conservative-60us | 124 | 1.76e-6 | OK | 8 |
| 54 | 128 | surface-d17 | 17 | 54 | 36,158 | 587.52 ms | 2,211,840 | optimistic-100ns | 1 | 0.006 | OK | 1 |
| 54 | 128 | surface-d23 | 23 | 54 | 197,078 | 794.88 ms | 2,211,840 | moderate-10us | 28 | 3.87e-5 | OK | 4 |
| 54 | 128 | surface-d31 | 31 | 54 | 1,591,734 | 1.07 s | 2,211,840 | conservative-60us | 124 | 2.25e-6 | OK | 8 |
| 54 | 256 | surface-d19 | 19 | 54 | 43,934 | 1.31 s | 4,423,680 | optimistic-100ns | 1 | 0.002 | OK | 1 |
| 54 | 256 | surface-d23 | 23 | 54 | 197,078 | 1.59 s | 4,423,680 | moderate-10us | 28 | 7.75e-5 | OK | 3 |
| 54 | 256 | surface-d31 | 31 | 54 | 1,591,734 | 2.14 s | 4,423,680 | conservative-60us | 124 | 4.50e-6 | OK | 7 |
| 80 | 8 | gross-bb-144-12-12 | 12 | 7 | 7,016 | 38.40 ms | 204,800 | optimistic-100ns | 1 | 0.005 | OK | 1 |
| 80 | 8 | surface-d23 | 23 | 80 | 224,560 | 73.60 ms | 204,800 | moderate-10us | 28 | 3.59e-6 | OK | 6 |
| 80 | 8 | surface-d31 | 31 | 80 | 1,641,680 | 99.20 ms | 204,800 | conservative-60us | 124 | 2.08e-7 | OK | 10 |
| 80 | 100 | surface-d17 | 17 | 80 | 51,160 | 680.00 ms | 2,560,000 | optimistic-100ns | 1 | 0.007 | OK | 1 |
| 80 | 100 | surface-d23 | 23 | 80 | 224,560 | 920.00 ms | 2,560,000 | moderate-10us | 28 | 4.48e-5 | OK | 4 |
| 80 | 100 | surface-d31 | 31 | 80 | 1,641,680 | 1.24 s | 2,560,000 | conservative-60us | 124 | 2.60e-6 | OK | 8 |
| 80 | 128 | surface-d17 | 17 | 80 | 51,160 | 870.40 ms | 3,276,800 | optimistic-100ns | 1 | 0.009 | OK | 1 |
| 80 | 128 | surface-d23 | 23 | 80 | 224,560 | 1.18 s | 3,276,800 | moderate-10us | 28 | 5.74e-5 | OK | 4 |
| 80 | 128 | surface-d31 | 31 | 80 | 1,641,680 | 1.59 s | 3,276,800 | conservative-60us | 124 | 3.33e-6 | OK | 8 |
| 80 | 256 | surface-d19 | 19 | 80 | 62,680 | 1.95 s | 6,553,600 | optimistic-100ns | 1 | 0.003 | OK | 1 |
| 80 | 256 | surface-d23 | 23 | 80 | 224,560 | 2.36 s | 6,553,600 | moderate-10us | 28 | 1.15e-4 | OK | 3 |
| 80 | 256 | surface-d31 | 31 | 80 | 1,641,680 | 3.17 s | 6,553,600 | conservative-60us | 124 | 6.67e-6 | OK | 7 |
| 100 | 8 | gross-bb-144-12-12 | 12 | 9 | 7,592 | 48.00 ms | 256,000 | optimistic-100ns | 1 | 0.006 | OK | 1 |
| 100 | 8 | surface-d19 | 19 | 100 | 242,100 | 76.00 ms | 256,000 | moderate-10us | 34 | 1.26e-4 | OK | 4 |
| 100 | 8 | surface-d31 | 31 | 100 | 1,680,100 | 124.00 ms | 256,000 | conservative-60us | 124 | 2.60e-7 | OK | 10 |
| 100 | 100 | surface-d17 | 17 | 100 | 62,700 | 850.00 ms | 3,200,000 | optimistic-100ns | 1 | 0.008 | OK | 1 |
| 100 | 100 | surface-d19 | 19 | 100 | 242,100 | 950.00 ms | 3,200,000 | moderate-10us | 34 | 0.002 | OK | 2 |
| 100 | 100 | surface-d31 | 31 | 100 | 1,680,100 | 1.55 s | 3,200,000 | conservative-60us | 124 | 3.25e-6 | OK | 8 |
| 100 | 128 | surface-d19 | 19 | 100 | 77,100 | 1.22 s | 4,096,000 | optimistic-100ns | 1 | 0.002 | OK | 1 |
| 100 | 128 | surface-d19 | 19 | 100 | 242,100 | 1.22 s | 4,096,000 | moderate-10us | 34 | 0.002 | OK | 1 |
| 100 | 128 | surface-d31 | 31 | 100 | 1,680,100 | 1.98 s | 4,096,000 | conservative-60us | 124 | 4.17e-6 | OK | 7 |
| 100 | 256 | surface-d19 | 19 | 100 | 77,100 | 2.43 s | 8,192,000 | optimistic-100ns | 1 | 0.004 | OK | 1 |
| 100 | 256 | surface-d19 | 19 | 100 | 242,100 | 2.43 s | 8,192,000 | moderate-10us | 34 | 0.004 | OK | 1 |
| 100 | 256 | surface-d31 | 31 | 100 | 1,680,100 | 3.97 s | 8,192,000 | conservative-60us | 124 | 8.33e-6 | OK | 7 |

## Finite serial rotation-start demand fixture (L=12, p=8, first 16 rotations)

Atomic demand at each rotation start is a declared conservative trace, not a gate-level synthesis schedule. No initial inventory; one entire gross-code block per buffered T state is a declared footprint assumption.
| candidate | factories | physical qubits | total stall (ns) | last demand ready (ns) | deadline and error |
|---|---|---|---|---|---|
| mean-capacity | 1 | 23432 | 6400 | 186400 | FAIL |
| one-extra-staggered | 2 | 28432 | 3200 | 183200 | OK |

## Exact finite stochastic factory chance-constraint fixture

Two-state atomic burst, 2 production periods, independent 90% per-attempt success (synthetic stress assumption). Required on-time probability: 95%; the separate delivered-state error budget is unchanged.
| candidate | physical qubits | exact on-time probability | admission |
|---|---|---|---|
| one-factory | 5576 | 81/100 | FAIL |
| two-factories | 10576 | 9963/10000 | OK |

The exact finite reference counts failed attempts, inventory truncation and stalls. It does not certify correlated faults, routing, variable-duration cultivation, or hardware yield.

## Variable-duration stage restart fixture

Same declared full successful duration and 25% attempt yield; early failed stages restart immediately. One-state burst; deadline five production ticks, required on-time probability 40%.
| candidate | mean time / accepted output (ns) | on-time probability | reserved qubits | admission |
|---|---|---|---|---|
| fixed-duration | 1200/1 | 1/4 | 5288 | FAIL |
| early-restart | 800/1 | 7/16 | 5288 | OK |

Synthetic independent conditional checks; no experimentally validated cultivation yield, fidelity, or patch reuse.

## Gross-code (fixed d=12) physical-error sensitivity, L=80, p=128

| p_phys | eps_total | budget |
|---|---|---|
| 1e-3 | 0.075 | FAIL |
| 3e-4 | 1.96e-5 | OK |
| 1e-4 | 3.28e-6 | OK |

## Assumption-constants audit (provenance gate)

| id | value | kind | provenance (workIds) | bound to |
|---|---|---|---|---|
| gross-code-params | [[144,12,12]], 288 total qubits per block incl. 144 ancillas | citation-anchored | bravyi-2024-gross; ibm-blog-qldpc; ec-zoo-gross | grossCode.k = 12 |
| gross-code-distance | 12 | citation-anchored | bravyi-2024-gross; ec-zoo-gross | grossCode.d = 12 |
| gross-code-pseudo-threshold | 0.007 | citation-anchored | bravyi-2024-gross; ibm-blog-qldpc | grossCode.threshold = 0.007 |
| surface-threshold-default | 0.006 | engineering-assumption | fowler-2012-surface; ec-zoo-thresholds | surfaceCode.defaultThreshold = 0.006 |
| logical-error-prefactor | 0.1 | engineering-assumption | fowler-2012-surface | DEFAULT_FT_ASSUMPTIONS.logicalErrorModel.amplitude = 0.1 |
| physical-error-default | 0.001 | engineering-assumption | — | DEFAULT_FT_ASSUMPTIONS.pPhys = 0.001 |
| cycle-time-us | 1 | engineering-assumption | fowler-2012-surface | DEFAULT_FT_ASSUMPTIONS.cycleTimeUs = 1 |
| rounds-per-op-distance-factor | 1 | engineering-assumption | — | DEFAULT_FT_ASSUMPTIONS.roundsPerOpDistanceFactor = 1 |
| target-circuit-error | 0.01 | engineering-assumption | — | DEFAULT_FT_ASSUMPTIONS.targetCircuitError = 0.01 |
| synthesis-tcount-coefficient | 3 | citation-anchored | ross-selinger-2014; kmm-2013-synthesis | DEFAULT_FT_ASSUMPTIONS.synthesis.coefficient = 3 |
| synthesis-tcount-additive | 4 | engineering-assumption | ross-selinger-2014 | DEFAULT_FT_ASSUMPTIONS.synthesis.additiveConstant = 4 |
| synthesis-epsilon | 0.000001 | engineering-assumption | — | DEFAULT_FT_ASSUMPTIONS.synthesis.epsilon = 0.000001 |
| t-factory-scenarios | (100ns, 5k, 1e-12) / (10us, 5k, 1e-12) / (60us, 12k, 1e-12) | engineering-assumption | gidney-ekera-2021; gidney-2025-rsa | — |
| t-factory-eps-per-t | 1e-12 | engineering-assumption | gidney-ekera-2021 | DEFAULT_FT_ASSUMPTIONS.tFactory.epsilonPerT = 1e-12 |
| decoder-cpu-latency | 1000 | engineering-assumption | bascones-2025-bposd-hw; fpga-relay-bp-2025 | — |
| decoder-fpga-latency | 100 | engineering-assumption | google-2024-below-threshold; fpga-relay-bp-2025 | — |
| decoder-asic-latency | 1 | engineering-assumption | riverlane-realtime; bascones-2025-bposd-hw | — |
| logical-error-suppression-lambda | 2.14 | citation-anchored | google-2024-below-threshold; princeton-below-threshold | — |
| d7-logical-error-per-cycle | 0.00143 | citation-anchored | google-2024-below-threshold; princeton-below-threshold | — |
| qaoa-noise-finite-depth | finite optimal QAOA depth under per-layer depolarizing noise; ~2%/gate caps useful depth near 3 | citation-anchored | marshall-2020-qaoa-noise; pan-2022-depth-opt | — |

Gate: PASS — 20 rows, 7 citation-anchored (>= 2 independent works each), 13 labeled engineering assumptions.