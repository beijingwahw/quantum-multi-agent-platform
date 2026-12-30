import { buildSubspaceModel } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { certifySubspaceLeadingSupportOrder } from './subspace-leading-support-order.js';
import {
  certifySubspaceSmallAngleNoncancellation,
  type SubspaceSmallAngleNoncancellationRequest,
} from './subspace-small-angle-noncancellation.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { certifySubspaceCoefficientAwareAngle } from './subspace-coefficient-aware-angle.js';
export interface SubspaceSmallAngleObjectiveMassRequest extends Omit<
  SubspaceSmallAngleNoncancellationRequest,
  'targetBasisIndex'
> {
  readonly angleStrategy?: 'uniform-conservative' | 'coefficient-aware';
  readonly minimumNormalizedReachableQuality: {
    readonly numerator: string;
    readonly denominator: string;
  };
}
/** Sum rigorous disjoint per-basis positive small-angle probability lower
 * bounds over the exact canonical objective threshold population. All
 * states use the same analytic angle, no shot or realized optimum claim. */
export function certifySubspaceSmallAngleObjectiveMass(
  input: SubspaceSmallAngleObjectiveMassRequest,
) {
  const r = structuredClone(input),
    target = parseExactProbabilityFraction(
      r.minimumNormalizedReachableQuality.numerator,
      r.minimumNormalizedReachableQuality.denominator,
      256,
    ),
    buildOptions = { ...r.buildOptions, objectivePrecision: 'exact-centered' as const };
  const scope =
    'exact-common-small-angle-canonical-objective-event-probability-lower-bound-no-performance-guarantee' as const;
  const leading = certifySubspaceLeadingSupportOrder({ ...r, buildOptions });
  if (leading.certificate === null)
    return { status: 'leading-proof-withheld' as const, scope, certificate: null };
  const strategy: unknown = r.angleStrategy ?? 'uniform-conservative';
  if (strategy !== 'uniform-conservative' && strategy !== 'coefficient-aware')
    throw new RangeError('Invalid analytic common-angle strategy');
  const angle =
    strategy === 'coefficient-aware'
      ? certifySubspaceCoefficientAwareAngle({
          ...r,
          buildOptions,
          targetBasisIndex: r.initialBasisIndex,
        })
      : certifySubspaceSmallAngleNoncancellation({
          ...r,
          buildOptions,
          targetBasisIndex: r.initialBasisIndex,
        });
  if (angle.certificate === null)
    return { status: 'angle-proof-withheld' as const, scope, certificate: null };
  const model = buildSubspaceModel(r.problem, {
    ...buildOptions,
    dimensionCap: r.dimensionCap,
    maxExactCostWork: r.maxWork,
    maxRectangularSwapWork: r.maxWork,
  });
  if (
    model?.exactCenteredCost === undefined ||
    subspaceModelDigest(model) !== leading.certificate.modelDigest ||
    angle.certificate.diagnosticDigest !== leading.certificate.diagnosticDigest
  )
    throw new Error('Small-angle objective canonical model identity mismatch');
  const bits = r.maxProbabilityCertificateBits,
    D = BigInt(angle.certificate.commonPositiveAngleUpper.denominator),
    min = model.exactCenteredCost.minimumEnergyUnits,
    max = model.exactCenteredCost.maximumEnergyUnits,
    span = max - min;
  let lower = exactProbability(0n, 1n, bits);
  const qualifying = [];
  try {
    for (const row of leading.certificate.rows) {
      const energy = model.exactCenteredCost.energyUnits[row.basisIndex]!;
      if ((max - energy) * target.q < target.p * span) continue;
      const k = row.leadingOrder,
        c = BigInt(row.leadingCoefficientMagnitude),
        exponent = 2 * k;
      if (D !== 1n && exponent * D.toString(2).length + 3 > bits + exponent)
        return {
          status: 'objective-probability-budget-exhausted' as const,
          scope,
          certificate: null,
        };
      const d = D === 1n ? 1n : 4n * D ** BigInt(exponent),
        n = D === 1n ? 1n : c * c;
      if (d.toString(2).length > bits || n.toString(2).length > bits)
        return {
          status: 'objective-probability-budget-exhausted' as const,
          scope,
          certificate: null,
        };
      const p = exactProbability(n, d, bits);
      lower = addExactProbability(lower, p, bits);
      qualifying.push({
        basisIndex: row.basisIndex,
        leadingOrder: k,
        leadingCoefficientMagnitude: row.leadingCoefficientMagnitude,
        probabilityLower: serializeExactProbability(p),
      });
    }
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return {
        status: 'objective-probability-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
  return {
    status: 'certified-objective-event-lower-bound' as const,
    scope,
    certificate: {
      modelDigest: leading.certificate.modelDigest,
      angleMultiplierDigest: leading.certificate.angleMultiplierDigest,
      commonAngle: angle.certificate.commonPositiveAngleUpper,
      angleStrategy: strategy,
      target: r.minimumNormalizedReachableQuality,
      qualifying,
      objectiveEventProbabilityLower: serializeExactProbability(lower),
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
