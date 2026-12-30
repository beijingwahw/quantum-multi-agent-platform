import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  certifyCzzdExactRationalTarget,
  type CzzdExactRationalTargetRequest,
} from './czzd-exact-rational-target.js';
export interface CzzdInstanceLayerResource {
  readonly layer: string;
  readonly durationTicks: number;
  readonly halfDiamondErrorUpper: { readonly numerator: string; readonly denominator: string };
}
export interface CzzdCertifiedInstanceResourcePlanRequest {
  readonly target: CzzdExactRationalTargetRequest;
  readonly hardwareProfileId: string;
  readonly independentParallelZzDeclared: boolean;
  readonly layers: readonly CzzdInstanceLayerResource[];
  readonly maxDurationTicks: number;
  readonly maxTotalHalfDiamondError: { readonly numerator: string; readonly denominator: string };
}
/** Concrete-model resource admission for one independently verified exact
 * target, not the paper's family-wide worst-case comparison. The declared
 * sequential layer durations and channel diamond errors are composed without
 * assuming statistical independence. Channel error bounds are external. */
export function planCzzdCertifiedInstanceResources(
  input: CzzdCertifiedInstanceResourcePlanRequest,
) {
  const r = structuredClone(input),
    scope =
      'declared-concrete-CZZD-instance-time-and-composable-channel-error-budget-not-hardware-certificate' as const,
    nn = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    typeof r.hardwareProfileId !== 'string' ||
    !r.hardwareProfileId.trim() ||
    typeof r.independentParallelZzDeclared !== 'boolean' ||
    r.layers.length !== 17 ||
    !nn(r.maxDurationTicks)
  )
    throw new RangeError('Invalid CZZD instance resource context');
  const expected = Array.from({ length: 17 }, (_, i) =>
    i % 2 === 0 ? `K${i / 2}` : `A${(i + 1) / 2}`,
  );
  if (r.layers.some((l, i) => l.layer !== expected[i] || !nn(l.durationTicks)))
    throw new RangeError('Require all 17 CZZD layer records in physical execution order');
  const a = boundedComplexRational(r.target.circuit.template.maxRationalBits),
    prob = (x: { readonly numerator: string; readonly denominator: string }) => {
      const z = a.pc({
        realNumerator: x.numerator,
        imaginaryNumerator: '0',
        denominator: x.denominator,
      }).re;
      if (z.n < 0n || z.n > z.d) throw new RangeError('Invalid channel error bound');
      return z;
    };
  const budget = prob(r.maxTotalHalfDiamondError),
    channel = r.layers.reduce((z, l) => a.add(z, prob(l.halfDiamondErrorUpper)), a.f(0n)),
    totalTicks = r.layers.reduce((z, l) => z + BigInt(l.durationTicks), 0n);
  const target = certifyCzzdExactRationalTarget(r.target);
  if (target.certificate === null || target.status !== 'strict-exact-target-error-admitted')
    return {
      status: 'target-compilation-certificate-not-admitted' as const,
      scope,
      certificate: null,
    };
  const proof = target.certificate.targetProof.certificate;
  const compile = prob(proof.conditionalOperatorErrorUpper),
    sum = a.add(compile, channel),
    total = a.sub(sum, a.f(1n)).n > 0n ? a.f(1n) : sum,
    timeAdmitted = totalTicks <= BigInt(r.maxDurationTicks),
    errorAdmitted = a.sub(budget, total).n >= 0n;
  return {
    status:
      r.independentParallelZzDeclared && timeAdmitted && errorAdmitted
        ? ('declared-instance-resource-admitted' as const)
        : ('declared-instance-resource-not-admitted' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            proof.modelDigest,
            r.hardwareProfileId,
            r.independentParallelZzDeclared,
            r.layers,
            r.maxDurationTicks,
            r.maxTotalHalfDiamondError,
          ]),
        )
        .digest('hex'),
      targetDigest: proof.targetApproximationDigest,
      circuitMatrixDigest: proof.circuitMatrixDigest,
      hardwareProfileId: r.hardwareProfileId,
      parallelLayerCount: 8,
      localLayerCount: 9,
      totalDurationTicks: totalTicks.toString(),
      maxDurationTicks: String(r.maxDurationTicks),
      compilationHalfDiamondUpper: serializeSignedRational(compile),
      declaredLayerHalfDiamondSum: serializeSignedRational(channel),
      totalHalfDiamondUpper: serializeSignedRational(total),
      maxTotalHalfDiamondError: serializeSignedRational(budget),
      timeAdmitted,
      errorAdmitted,
      parallelCapabilityDeclared: r.independentParallelZzDeclared,
      declaredLayerBoundsIndependentlyMeasured: false as const,
      familyWideComparisonEstablished: false as const,
      hardwarePerformanceEstablished: false as const,
    },
  };
}
