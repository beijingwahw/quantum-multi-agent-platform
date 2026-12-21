# Frontier research control plane

The platform now treats new quantum theory as a falsifiable research stream rather than a production assumption.

`FrontierResearchEngine` keeps five tracks in an explicit ledger:

- error-aware QAOA and readout-aware selection;
- gap-aware counterdiabatic annealing;
- Fubini–Study / quantum natural-gradient trainability;
- tensor-network optimum certificates;
- honest quantum-advantage boundaries with matched classical baselines.

Each claim has a prior, a provenance-bearing observation schema, a deterministic posterior update, and a promotion state (`proposed`, `inconclusive`, `supported`, `refuted`). `nextExperiment()` chooses the unresolved claim with the highest information value. No hypothesis changes scheduler policy by itself.

This is intentionally a research ledger, not evidence of a quantum speedup. Every positive result must survive an end-to-end benchmark, a matched classical baseline, and a reproducible artifact.

```ts
import { FrontierResearchEngine } from 'quantum-multi-agent-platform';

const research = new FrontierResearchEngine();
const experiment = research.nextExperiment();
research.observe({
  id: 'bench-2026-12-21-a',
  hypothesisId: experiment.hypothesisId,
  success: true,
  effectSize: 0.18,
  standardError: 0.04,
  sampleSize: 200,
  provenance: 'out/bench/noise-aware-qaoa.json',
});
```

### Job-shop scheduling windows

Inspired by [Solving Job Shop Scheduling by Iterative Quantum Annealing](https://doi.org/10.1002/qute.70573),
`propagateJobShopWindows` propagates precedence bounds forward and backward and uses the
longest precedence path and maximum single-resource workload as lower bounds. The resulting
windows safely prune a time-indexed model but do not prove that the retained choices admit a
schedule. `validateJobShopSchedule` checks a complete witness before it can tighten the
makespan upper bound. This is classical preprocessing and validation, not an annealer integration
or a claim of quantum advantage.
`improveJobShopSchedule` takes any proposal backend and tries lower horizons within an explicit
round budget. A missing or invalid proposal leaves the last feasible schedule intact and does
not prove infeasibility or optimality.

### Scheduling compiler ablation

`compareSchedulingCompilers` compares a penalty-QUBO baseline, a program-based variant inspired
by [Prog-QAOA](https://doi.org/10.22331/q-2025-03-20-1663), and a constraint-preserving
variant inspired by [SAQC](https://arxiv.org/abs/2609.05737). Run all variants on the same
scheduling fixture and target coupling map/gate basis. Feasibility and feasible objective
values must match the independently generated fixture before resource deltas are reported.
Success rates use all shots as their denominator. The harness evaluates provided results;
it does not implement those compilers or infer circuit equivalence outside the fixture.
