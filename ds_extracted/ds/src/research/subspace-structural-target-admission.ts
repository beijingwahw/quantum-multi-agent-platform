import { parseExactProbabilityFraction } from './exact-probability.js';
import { certifySubspaceFiniteDepthAccessibility } from './subspace-finite-depth-accessibility.js';
import {
  simulateSubspaceBasisSeededOrder,
  type SubspaceBasisSeededOrderSimulationRequest,
} from './subspace-basis-seeded-order-simulation.js';
export interface SubspaceStructuralTargetAdmissionRequest {
  readonly simulation: SubspaceBasisSeededOrderSimulationRequest;
  readonly minimumNormalizedReachableQuality: {
    readonly numerator: string;
    readonly denominator: string;
  };
}
/** Refuse a structurally impossible declared objective target before any
 * basis-seeded state-vector execution. Admission means only the support
 * outer bound does not rule the target out, not that angles achieve it. */
export function admitSubspaceStructuralTarget(input: SubspaceStructuralTargetAdmissionRequest) {
  const r = structuredClone(input),
    target = parseExactProbabilityFraction(
      r.minimumNormalizedReachableQuality.numerator,
      r.minimumNormalizedReachableQuality.denominator,
      256,
    );
  const s = r.simulation,
    scope =
      'structural-target-necessary-admission-before-basis-seeded-ideal-simulation-not-sufficiency' as const;
  const bound = certifySubspaceFiniteDepthAccessibility({
    ...s,
    buildOptions: { ...s.buildOptions, objectivePrecision: 'exact-centered' },
    initialBasisIndices: [s.initialBasisIndex],
    layerGroups: s.layers.map((l) => l.mixers.map((m) => m.group)),
  });
  if (bound.certificate === null)
    return { status: 'support-proof-withheld' as const, scope, evidence: null };
  const max = BigInt(bound.certificate.globalMaximumEnergyUnits),
    min = BigInt(bound.certificate.globalMinimumEnergyUnits),
    best = BigInt(bound.certificate.final.bestEnergyUnits);
  if ((max - best) * target.q < target.p * (max - min))
    return {
      status: 'structural-target-refused' as const,
      scope,
      evidence: {
        support: bound.certificate,
        simulation: null,
        simulationExecuted: false as const,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  const simulated = simulateSubspaceBasisSeededOrder(s);
  if (simulated.evidence === null)
    return { status: 'simulation-withheld' as const, scope, evidence: null };
  if (
    simulated.evidence.modelDigest !== bound.certificate.modelDigest ||
    simulated.evidence.structuralBound.diagnosticDigest !== bound.certificate.diagnosticDigest
  )
    throw new Error('Structural target and executed simulation support identity mismatch');
  return {
    status: 'necessary-structural-target-admitted-and-simulated' as const,
    scope,
    evidence: {
      support: bound.certificate,
      simulation: simulated.evidence,
      simulationExecuted: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
