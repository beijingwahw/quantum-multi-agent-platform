/** Matched-budget finite-shot synthetic QAOA comparison, not hardware results. */
import { performance } from 'node:perf_hooks';
import { mulberry32 } from '../src/utils/rng.js';
import {
  computeEnergies,
  QuantumStateVector,
  decodeAssignment,
  isValidAssignment,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { normalizedEnergies, sampleIndexByProbabilities } from '../src/core/solver-common.js';
import {
  optimizeBudgetedVariational,
  type BudgetedVariationalMethod,
  type VariationalObjectiveEvaluator,
  type VariationalHeldOutEvidence,
} from '../src/research/budgeted-variational-optimizer.js';
const methods: readonly BudgetedVariationalMethod[] = [
  'adam-spsa',
  'spsa',
  'adam-finite-difference',
];
const rng = mulberry32(261227536);
interface ExactScore {
  mean: number;
  validMass: number;
  optimalHardMass: number;
}
interface BenchmarkRow {
  trial: number;
  method: BudgetedVariationalMethod;
  iterations: number;
  evaluations: number;
  shots: number;
  initialExact: ExactScore;
  finalExact: ExactScore;
  exactLossImprovement: number;
  heldOut: VariationalHeldOutEvidence;
  elapsedMs: number;
  exactHardFeasibleOptimum: number;
  offlineExactStateScoresPerMethod: number;
}
const rows: BenchmarkRow[] = [];
for (let trial = 0; trial < 16; trial++) {
  const q: AssignmentProblem = {
    taskIds: ['t0', 't1'],
    agentIds: ['a0', 'a1', 'a2'],
    weights: Array.from({ length: 2 }, () =>
      Array.from({ length: 3 }, () => 1 + Math.floor(rng() * 10)),
    ),
    ineligible: [
      [false, rng() < 0.3, false],
      [false, false, rng() < 0.3],
    ],
    couplings: new Map(),
    penaltyOneHot: 8,
    penaltyCapacity: 8,
  };
  const info = computeEnergies(q, 'hardware-qubo'),
    energies = normalizedEnergies(info.energies, info.min, info.max, 1),
    n = info.nqubits;
  const valid = Array.from({ length: info.dim }, (_, i) =>
    isValidAssignment(q, decodeAssignment(i, 2, 3)),
  );
  let bestHard = Infinity;
  for (let i = 0; i < info.dim; i++) if (valid[i]) bestHard = Math.min(bestHard, info.energies[i]!);
  function state(angles: readonly number[]) {
    const circuit = new QuantumStateVector(n);
    circuit.setUniformSuperposition();
    for (let l = 0; l < 2; l++) {
      circuit.applyCostPhase(angles[l]!, energies);
      circuit.applyMixer(angles[l + 2]!);
    }
    return circuit.probabilities();
  }
  const initial = [0.3, 0.6, 0.7, 0.35];
  function exact(angles: readonly number[]) {
    const probs = state(angles);
    let mean = 0,
      validMass = 0,
      optimalHardMass = 0;
    for (let i = 0; i < probs.length; i++) {
      mean += probs[i]! * energies[i]!;
      if (valid[i]) {
        validMass += probs[i]!;
        if (info.energies[i] === bestHard) optimalHardMass += probs[i]!;
      }
    }
    return { mean, validMass, optimalHardMass };
  }
  const initialExact = exact(initial);
  for (const method of methods) {
    const evaluate: VariationalObjectiveEvaluator = (call) => {
      const p = state(call.parameters),
        r = mulberry32(call.seed),
        counts = new Map<number, number>();
      for (let shot = 0; shot < call.requestedShots; shot++) {
        const chosen = sampleIndexByProbabilities(p, r),
          cost = energies[chosen]!;
        counts.set(cost, (counts.get(cost) ?? 0) + 1);
      }
      return {
        artifactId: trial + ':' + method + ':' + call.sequence,
        evidenceOrigin: 'simulated',
        outcomes: [...counts].map(([value, count]) => ({ value, count })),
      };
    };
    const start = performance.now(),
      report = await optimizeBudgetedVariational(
        {
          method,
          initial,
          bounds: [
            { min: -Math.PI, max: Math.PI },
            { min: -Math.PI, max: Math.PI },
            { min: -Math.PI / 2, max: Math.PI / 2 },
            { min: -Math.PI / 2, max: Math.PI / 2 },
          ],
          maxEvaluations: 80,
          maxShots: 80 * 256,
          shotsPerEvaluation: 256,
          validationPairs: 4,
          seed: 100 + trial,
          learningRate: method === 'spsa' ? 0.15 : 0.02,
          probeRadius: 0.15,
          evidenceOrigin: 'simulated',
        },
        evaluate,
      );
    const elapsedMs = performance.now() - start;
    if (
      report.status !== 'complete' ||
      report.attemptedEvaluations !== 80 ||
      report.chargedShots !== 80 * 256 ||
      !report.validation
    )
      throw new Error('Matched-budget optimizer failed');
    const finalExact = exact(report.finalParameters);
    rows.push({
      trial,
      method,
      iterations: report.iterations,
      evaluations: report.attemptedEvaluations,
      shots: report.chargedShots,
      initialExact,
      finalExact,
      exactLossImprovement: initialExact.mean - finalExact.mean,
      heldOut: report.validation,
      elapsedMs,
      exactHardFeasibleOptimum: bestHard,
      offlineExactStateScoresPerMethod: 2,
    });
  }
}
function median(v: number[]) {
  const a = v.slice().sort((a, b) => a - b);
  return (a[(a.length - 1) >> 1]! + a[a.length >> 1]!) / 2;
}
console.log(
  JSON.stringify(
    {
      trials: 16,
      methods: methods.map((method) => {
        const a = rows.filter((r) => r.method === method);
        return {
          method,
          medianExactImprovement: median(a.map((r) => r.exactLossImprovement)),
          medianFinalHardFeasibleMass: median(a.map((r) => r.finalExact.validMass)),
          medianFinalHardOptimalMass: median(a.map((r) => r.finalExact.optimalHardMass)),
          heldOutImprovementCertified: a.filter((r) => r.heldOut.conclusion === 'lower-final-loss')
            .length,
        };
      }),
      scope:
        'seeded finite-shot simulator benchmark, matched evaluations and shots, offline exact state scoring separately disclosed; no hardware/quantum advantage claim',
      rows,
    },
    null,
    2,
  ),
);
