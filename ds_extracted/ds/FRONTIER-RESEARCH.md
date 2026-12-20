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
