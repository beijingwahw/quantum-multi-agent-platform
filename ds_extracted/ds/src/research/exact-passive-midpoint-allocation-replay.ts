import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyPassiveMidpointPiecewiseError } from './exact-passive-midpoint-error-replay.js';
import type {
  PassiveMidpointAllocationRequest,
  allocateCertifiedPassiveMidpointSteps,
} from './exact-passive-midpoint-allocation.js';
export type PassiveMidpointAllocationReport = ReturnType<
  typeof allocateCertifiedPassiveMidpointSteps
>;

/** Independent finite integer DP over total substeps, rather than replaying
 * the producer's greedy sequence. Withhold any unsupported optimum. */
export function verifyPassiveMidpointAllocation(
  r: PassiveMidpointAllocationRequest,
  e: PassiveMidpointAllocationReport,
  maxReplayTransitions: number,
) {
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  try {
    const int = (v: number, lo: number, hi: number) =>
      Number.isSafeInteger(v) && v >= lo && v <= hi;
    if (
      !int(r.maxSubsteps, 1, 64) ||
      r.steps.length < 1 ||
      r.steps.length > r.maxSubsteps ||
      !int(r.toleranceNumerator, 0, 1000000) ||
      !int(r.toleranceDenominator, 1, 1000000) ||
      r.toleranceNumerator >= 2 * r.toleranceDenominator ||
      !int(maxReplayTransitions, 1, 10000000)
    )
      return mismatch('Invalid original allocation or independent replay budget');
    if (
      e.status !== 'certified' ||
      Object.is(e.certificate, null) ||
      !Object.is(
        e.scope,
        'minimal-equal-subdivision-count-for-uncapped-rational-error-bound-not-global-integrator-optimum',
      )
    )
      return mismatch('Original allocation optimality proof withheld or scope differs');
    const c = e.certificate,
      requiredTransitions = r.steps.length * (r.maxSubsteps + 1) ** 2;
    if (requiredTransitions > maxReplayTransitions)
      return {
        status: 'independent-allocation-work-withheld' as const,
        requiredTransitions,
        certificate: null,
      };
    const base = verifyPassiveMidpointPiecewiseError(r, c.baseProof);
    if (!base.certificate || Object.is(c.baseProof.certificate, null))
      return mismatch('Original unsubdivided proof failed independent replay');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      tol = a.f(BigInt(r.toleranceNumerator), BigInt(r.toleranceDenominator));
    const coefficients = c.baseProof.certificate.perStep.map((step, i) => {
      const x = a.scale(
        a.f(BigInt(step.generatorNormUpper.numerator), BigInt(step.generatorNormUpper.denominator)),
        BigInt(r.steps[i]!.stepNumerator),
        BigInt(r.steps[i]!.stepDenominator),
      );
      return a.scale(a.mul(a.mul(x, x), x), 5n, 12n);
    });
    let dp = Array<SignedRational | null>(r.maxSubsteps + 1).fill(null);
    dp[0] = zero;
    for (const [i, v] of coefficients.entries()) {
      const next = Array<SignedRational | null>(r.maxSubsteps + 1).fill(null),
        cap = Math.min(r.maxSubsteps, Math.floor(1000000 / r.steps[i]!.stepDenominator));
      for (let j = 0; j < dp.length; j++) {
        const prefix = dp[j];
        if (prefix == null) continue;
        for (let n = 1; n <= cap && j + n <= r.maxSubsteps; n++) {
          const sum = a.add(prefix, a.scale(v, 1n, BigInt(n) ** 2n)),
            old = next[j + n];
          if (old == null || a.sub(sum, old).n < 0n) next[j + n] = sum;
        }
      }
      dp = next;
    }
    const first = dp.findIndex((x) => x !== null && a.sub(x, tol).n <= 0n);
    if (
      first < 0 ||
      first !== c.totalSubsteps ||
      c.substepsPerInterval.length !== coefficients.length ||
      c.substepsPerInterval.reduce((s, n) => s + n, 0) !== first ||
      c.substepsPerInterval.some(
        (n, i) => !int(n, 1, r.maxSubsteps) || n * r.steps[i]!.stepDenominator > 1000000,
      )
    )
      return mismatch('Original allocation not minimal feasible integer total');
    const bound = coefficients.reduce(
      (s, v, i) => a.add(s, a.scale(v, 1n, BigInt(c.substepsPerInterval[i]!) ** 2n)),
      zero,
    );
    if (
      a.sub(bound, dp[first]!).n !== 0n ||
      JSON.stringify(c.uncappedErrorUpper) !== JSON.stringify(serializeSignedRational(bound))
    )
      return mismatch('Allocation does not achieve exact minimum bound at first feasible total');
    const split = r.steps.flatMap((s, i) =>
      Array.from({ length: c.substepsPerInterval[i]! }, () => ({
        ...s,
        stepDenominator: s.stepDenominator * c.substepsPerInterval[i]!,
      })),
    );
    const before = c.baseProof.requiredWork + (first - r.steps.length) * r.steps.length,
      remaining = r.maxWork - before;
    if (remaining < 1) return mismatch('Original allocation work exceeded');
    const d = r.steps[0]!.transport.length;
    const refinedWork = split.reduce(
      (sum, s) => sum + 15 * d * d * d + 7 * s.dissipationFactor.length * d * d + 18 * d * d,
      2 * d * d * d,
    );
    const refined = verifyPassiveMidpointPiecewiseError(
      { ...r, steps: split, maxWork: remaining },
      {
        status: 'certified',
        scope: 'exact-rational-upper-bound-piecewise-constant-dissipative-evolution',
        requiredWork: refinedWork,
        certificate: c.refined,
      },
    );
    if (
      !refined.certificate ||
      c.work !== before + refinedWork ||
      JSON.stringify(refined.certificate.cumulativeOperatorNormErrorUpper) !==
        JSON.stringify(serializeSignedRational(bound))
    )
      return mismatch('Refined proof, original work tally or error bound differs');
    return {
      status: 'verified-minimal-certified-passive-midpoint-allocation' as const,
      requiredTransitions,
      certificate: {
        totalSubsteps: first,
        uncappedErrorUpper: serializeSignedRational(bound),
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
