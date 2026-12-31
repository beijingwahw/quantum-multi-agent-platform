# EXP2 — Quantum upper bounds (HW-WAIT certificates)

## A: Grover — three-way agreement (closed form / exact simulation / classical wall)

| N | k* | k*/sqrt(N) (-> pi/4 = 0.7854) | success at k* | classical output at k* queries ((k*+1)/N) | advantage factor |
| --- | --- | --- | --- | --- | --- |
| 64 | 6 | 0.7500 | 0.996586 | 1.094e-1 | 9.11e+0 |
| 256 | 12 | 0.7500 | 0.999947 | 5.078e-2 | 1.97e+1 |
| 1024 | 25 | 0.7813 | 0.999461 | 2.539e-2 | 3.94e+1 |
| 4096 | 50 | 0.7813 | 0.999945 | 1.245e-2 | 8.03e+1 |
| 16384 | 100 | 0.7813 | 1.000000 | 6.165e-3 | 1.62e+2 |

Closed form and exact state-vector evolution agree to 1e-12 at every size. The ratio compares output success at the SAME query budget under uniform unique-mark search. Classical output includes one final guess after negative queries; neither side is charged a verification query. No runtime or hardware advantage is inferred.

## B: DH-inspired heuristic (random valuations)

| N | optimal found | median queries | queries/sqrt(N) | classical exhaustive |
| --- | --- | --- | --- | --- |
| 256 | 16/16 | 209.5 | 13.09 | 256 |
| 1024 | 16/16 | 460 | 14.38 | 1024 |
| 4096 | 12/12 | 1031.5 | 16.12 | 4096 |

log-log slope of median queries vs N: 0.575 — the asymptotic law is 0.5; the excess is the level/ladder overhead of the implementation (queries/sqrt(N) creeps 13.1 -> 16.1 as N grows 256 -> 4096), reported as measured.

## C: DH on the assignment space of P2||Cmax instances

| n (jobs) | N = 2^n | DP optimum | DH attains optimum | median queries | queries/sqrt(N) |
| --- | --- | --- | --- | --- | --- |
| 8 | 256 | 75 | 10/10 | 194 | 12.13 |
| 10 | 1024 | 106 | 10/10 | 396.5 | 12.39 |
| 12 | 4096 | 120 | 10/10 | 824.5 | 12.88 |

These declared DH-inspired runs land on the exact DP optimum. This is a finite oracle-model check, not proof of universal success or hardware runtime.

## D: exact finite-budget threshold search

| window | worst exact success | worst ordered tie profile |
| --- | --- | --- |
| 1 | 8124571/10077696 | 1,5 |
| 2 | 91815713413/104485552128 | 1,1,1,1,2 |
| 3 | 105238613915/132239526912 | 1,1,1,1,1,1 |
| 4 | 10831147925617/15045919506432 | 1,1,1,1,1,1 |
| 5 | 25151646648703/36733201920000 | 1,1,1,1,1,1 |
| 6 | 14045795780797/21158324305920 | 1,1,1,1,1,1 |

All 32 ordered tie compositions at N=6 and 9 abstract queries are covered for each frozen window. Window 2 maximizes the exact worst-case success in this bank. The algorithm does not read rank counts. The query budget includes the seed and every verification; classical simulation reads and validation are distinct. Exhaustive classical evaluation fits in 9 queries in this tiny example, so this is NOT an advantage claim.

## E: numerical-estimator selection, finite exact law

| Grover iterations/trial | correct label | correct and accurate | no incumbent | rank-cap failure | rank-cap upper bound |
| --- | --- | --- | --- | --- | --- |
| 0 | 0.596979 | 0.552795 | 0.020036 | 0.257020 | 0.555863 |
| 1 | 0.400420 | 0.356237 | 0.020036 | 0.257020 | 0.555863 |
| 2 | 0.439436 | 0.395252 | 0.020036 | 0.257020 | 0.555863 |
| 3 | 0.636422 | 0.592238 | 0.020036 | 0.257020 | 0.555863 |

The two labels satisfy 2/3 per-label accuracy, but inaccurate low estimates can mislead the search. This exact finite fresh proposal model uses fixed iterations and a small validation cohort, not the optimized coherent filter of arXiv:2611.26606v1. General fresh-validation calibration on the declared bank selects 256 observations and requires 99 in each inclusive tail for false acceptance <= 0.05 at deficient-tail mass <= 1/3 and completeness >= 0.90 when both tails are >=9/20. No actual measured oracle or optimized complexity claim.
