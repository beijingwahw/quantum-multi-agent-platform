import {
  simulateSubspaceBasisSeededOrder,
  type SubspaceBasisSeededOrderSimulationRequest,
} from './subspace-basis-seeded-order-simulation.js';
import {
  certifyExactIndependentShotMinimum,
  type ExactIndependentShotMinimumRequest,
} from './exact-independent-shot-minimum.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
export interface SubspaceNumericalShotMinimumRequest extends Omit<
  ExactIndependentShotMinimumRequest,
  'perShotSuccess'
> {
  readonly simulation: SubspaceBasisSeededOrderSimulationRequest;
}
/** Exact independent-shot minimum for the declared actual numerical
 * simulator's normalized binary64 success weights. This is distinct from
 * a rigorous analytical lower probability or a physical hardware rate. */
export function certifySubspaceNumericalShotMinimum(input: SubspaceNumericalShotMinimumRequest) {
  const r = structuredClone(input),
    simulated = simulateSubspaceBasisSeededOrder(r.simulation),
    scope =
      'exact-shot-minimum-for-actual-numerical-born-weight-rational-model-not-hardware-or-analytical-probability' as const;
  if (simulated.evidence === null)
    return { status: 'simulation-withheld' as const, scope, certificate: null };
  const optimal = new Set(simulated.evidence.globalOptimalBasisIndices);
  let total = 0n,
    success = 0n;
  for (const [i, v] of simulated.evidence.probabilities.entries()) {
    const w = exactBinary64Units(v);
    if (w < 0n) throw new Error('Invalid negative numerical Born weight');
    total += w;
    if (optimal.has(i)) success += w;
  }
  const rate = serializeExactProbability(exactProbability(success, total, 65536));
  const proof = certifyExactIndependentShotMinimum({ ...r, perShotSuccess: rate });
  return {
    status: proof.status,
    scope,
    certificate: {
      modelDigest: simulated.evidence.modelDigest,
      structuralDigest: simulated.evidence.structuralBound.diagnosticDigest,
      numericalPerShotOptimalRate: rate,
      shotMinimum: proof.certificate,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
