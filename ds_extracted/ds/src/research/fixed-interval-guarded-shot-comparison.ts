import {
  optimizeFixedIntervalGuardedOrder,
  type FixedIntervalGuardedOrderSearchRequest,
} from './fixed-interval-guarded-order-search.js';
import { compileFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo.js';
import {
  certifyExactIndependentShotMinimum,
  type ExactIndependentShotMinimumRequest,
} from './exact-independent-shot-minimum.js';
export interface FixedIntervalGuardedShotComparisonRequest {
  readonly schedule: FixedIntervalGuardedOrderSearchRequest;
  readonly shotPolicy: Omit<ExactIndependentShotMinimumRequest, 'perShotSuccess'>;
}
/** Exact ideal fair sweep probabilities and independent preparation counts.
 * A plain X-only sweep from empty yields uniform binary strings. Guarded
 * variants have the same logical vertex count but extra conflict controls.
 * Keep these abstract counts distinct from native gates and hardware time. */
export function compareFixedIntervalGuardedShots(input: FixedIntervalGuardedShotComparisonRequest) {
  const r = structuredClone(input),
    scope = 'exact-ideal-fair-sweep-shot-and-logical-control-comparison-not-native-cost' as const;
  const p = optimizeFixedIntervalGuardedOrder(r.schedule);
  if (p.certificate === null)
    return { status: 'order-reference-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    compiled = compileFixedIntervalConflictQubo(r.schedule);
  if (compiled.certificate === null || compiled.modelDigest !== c.modelDigest)
    throw new Error('Guarded shot comparison original model identity mismatch');
  const arms = [
    {
      name: 'plain-x-uniform',
      order: null,
      numerator: String(c.optimalTargets),
      controlsPerPreparation: 0,
    },
    {
      name: 'guarded-baseline',
      order: c.baselineOrder,
      numerator: c.baselineOptimalProbabilityNumerator,
      controlsPerPreparation: 2 * compiled.certificate.conflicts.length,
    },
    {
      name: 'guarded-selected',
      order: c.selectedOrder,
      numerator: c.selectedOptimalProbabilityNumerator,
      controlsPerPreparation: 2 * compiled.certificate.conflicts.length,
    },
  ];
  const comparisons = arms.map((arm) => {
    const rate = { numerator: arm.numerator, denominator: c.denominator };
    const proof = certifyExactIndependentShotMinimum({ ...r.shotPolicy, perShotSuccess: rate });
    const count = proof.certificate?.minimumShots ?? null;
    return {
      ...arm,
      idealPerPreparationOptimalRate: rate,
      shotStatus: proof.status,
      shotCertificate: proof.certificate,
      logicalVertexRotations:
        count === null ? null : (BigInt(count) * BigInt(c.variables)).toString(),
      logicalNeighborControls:
        count === null ? null : (BigInt(count) * BigInt(arm.controlsPerPreparation)).toString(),
    };
  });
  const [plain, base, selected] = comparisons;
  if (
    plain?.shotCertificate &&
    base?.shotCertificate &&
    selected?.shotCertificate &&
    !(
      selected.shotCertificate.minimumShots <= base.shotCertificate.minimumShots &&
      base.shotCertificate.minimumShots <= plain.shotCertificate.minimumShots
    )
  )
    throw new Error('Exact guarded probability and shot monotonicity mismatch');
  return {
    status: 'compared' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      arms: comparisons,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
