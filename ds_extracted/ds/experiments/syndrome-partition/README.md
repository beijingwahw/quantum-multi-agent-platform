# Static syndrome partition: independent MILP baseline

Run from the platform package directory:

```sh
node --import tsx scripts/syndrome-partition-benchmark.ts | python experiments/syndrome-partition/compare_milp.py
```

Optional research environment: Python with NumPy and SciPy (validated with
SciPy 1.17.0). The TypeScript runtime has no Python dependency. The comparison
uses exactly the same synthetic supports for both algorithms, validates every
partition and compares against an independently formulated binary MILP solved
with HiGHS (10-second per-phase limit, zero relative MIP-gap target). Only
solver status OPTIMAL enters a claimed optimum comparison. It also reports
wall-clock measurements and the actual MIP gap, without comparing these
different implementations as equal-resource performance claims.

The five fixtures include an odd cycle, a clique whose local node-budget stops
before proof, the same clique with proof, a bipartite grid, and mixed X/Z
supports. On the 2026-12-28 run, all nonempty phases agreed with the MILP optimum
(zero group-count gap). The bounded clique correctly remained
feasible-unproven despite matching the independent optimum. This is a classical
static resource comparison, not a quantum-hardware result.
