import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyPassiveMidpointPiecewiseError } from './exact-passive-midpoint-error-replay.js';
import type {
  allocateHeterogeneousPassiveMidpointSteps,
  PassiveMidpointHeterogeneousAllocationRequest,
} from './exact-passive-midpoint-heterogeneous-allocation.js';
export type PassiveMidpointHeterogeneousAllocationReport = ReturnType<
  typeof allocateHeterogeneousPassiveMidpointSteps
>;
type Candidate = {
  counts: number[];
  total: number;
  ticks: bigint;
  volume: bigint;
  bound: SignedRational;
};
/** Independently enumerate every finite eligible count vector, without
 * collapsing DP states or trusting producer search diagnostics. */
export function verifyHeterogeneousPassiveMidpointAllocation(
  input: PassiveMidpointHeterogeneousAllocationRequest,
  e: PassiveMidpointHeterogeneousAllocationReport,
  maxIndependentTransitions: number,
) {
  const r = structuredClone(input),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const safe = (v: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(v) && v >= min && v <= max;
    if (
      !safe(r.maxSubsteps, 1, 64) ||
      r.steps.length < 1 ||
      r.steps.length > r.maxSubsteps ||
      r.intervalCosts.length !== r.steps.length ||
      !safe(r.toleranceNumerator, 0, 1000000) ||
      !safe(r.toleranceDenominator, 1, 1000000) ||
      r.toleranceNumerator >= 2 * r.toleranceDenominator ||
      !safe(r.maximumTicks, 0) ||
      !safe(r.maximumQubitTicks, 0) ||
      !safe(r.maximumPhysicalQubits, 0) ||
      !safe(r.maxDynamicStates, 1, 100000) ||
      !safe(r.maxDynamicTransitions, 1, 5000000) ||
      !safe(maxIndependentTransitions, 1, 10000000) ||
      r.intervalCosts.some(
        (c) =>
          !safe(c.ticks, 1) ||
          !safe(c.physicalQubits, 1) ||
          c.physicalQubits > r.maximumPhysicalQubits,
      )
    )
      return mismatch('Original heterogeneous finite resource constraints invalid');
    if (
      e.status !== 'certified-declared-heterogeneous-passive-midpoint-allocation' ||
      Object.is(e.certificate, null) ||
      !Object.is(e.scope, 'exact-declared-heterogeneous-serial-midpoint-finite-subdivision-class')
    )
      return mismatch('Original resource optimum proof withheld or scope differs');
    const c = e.certificate,
      base = verifyPassiveMidpointPiecewiseError(r, c.baseProof);
    if (!base.certificate || Object.is(c.baseProof.certificate, null))
      return mismatch('Unsubdivided generator proof not independently verified');
    const a = boundedComplexRational(r.maxRationalBits),
      tol = a.f(BigInt(r.toleranceNumerator), BigInt(r.toleranceDenominator));
    const coef = c.baseProof.certificate.perStep.map((s, i) => {
      const duration = r.steps[i]!,
        x = a.mul(
          a.f(BigInt(s.generatorNormUpper.numerator), BigInt(s.generatorNormUpper.denominator)),
          a.f(BigInt(duration.stepNumerator), BigInt(duration.stepDenominator)),
        );
      return a.scale(a.mul(x, a.mul(x, x)), 5n, 12n);
    });
    const compare = (x: Candidate, y: Candidate) => {
      if (x.volume !== y.volume) return x.volume < y.volume ? -1 : 1;
      if (x.ticks !== y.ticks) return x.ticks < y.ticks ? -1 : 1;
      if (x.total !== y.total) return x.total - y.total;
      const b = a.sub(x.bound, y.bound).n;
      if (b !== 0n) return b < 0n ? -1 : 1;
      for (let i = 0; i < x.counts.length; i++)
        if (x.counts[i] !== y.counts[i]) return x.counts[i]! - y.counts[i]!;
      return 0;
    };
    const stack: Candidate[] = [{ counts: [], total: 0, ticks: 0n, volume: 0n, bound: a.f(0n) }];
    let best: Candidate | null = null,
      transitions = 0;
    while (stack.length) {
      const prefix = stack.pop()!,
        i = prefix.counts.length;
      if (i === coef.length) {
        if (!best || compare(prefix, best) < 0) best = prefix;
        continue;
      }
      const s = r.steps[i]!,
        cost = r.intervalCosts[i]!;
      for (
        let n = 1;
        n + prefix.total + coef.length - i - 1 <= r.maxSubsteps && s.stepDenominator * n <= 1000000;
        n++
      ) {
        if (++transitions > maxIndependentTransitions)
          return { status: 'independent-heterogeneous-work-withheld' as const, certificate: null };
        const ticks = prefix.ticks + BigInt(cost.ticks) * BigInt(n),
          volume = prefix.volume + BigInt(cost.ticks) * BigInt(n) * BigInt(cost.physicalQubits);
        const bound = a.add(prefix.bound, a.mul(coef[i]!, a.f(1n, BigInt(n) * BigInt(n))));
        if (
          ticks > BigInt(r.maximumTicks) ||
          volume > BigInt(r.maximumQubitTicks) ||
          a.sub(bound, tol).n > 0n
        )
          continue;
        stack.push({
          counts: [...prefix.counts, n],
          total: prefix.total + n,
          ticks,
          volume,
          bound,
        });
      }
    }
    if (!best) return mismatch('No original eligible resource count vector');
    const error = serializeSignedRational(best.bound),
      peak = Math.max(...r.intervalCosts.map((x) => x.physicalQubits));
    if (
      JSON.stringify([
        c.counts,
        c.totalSubsteps,
        c.totalTicks,
        c.qubitTicks,
        c.peakPhysicalQubits,
        c.errorUpper,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        best.counts,
        best.total,
        String(best.ticks),
        String(best.volume),
        peak,
        error,
        false,
      ])
    )
      return mismatch(
        'Original exact heterogeneous objective minimum, canonical tie-break or resource ledger differs',
      );
    const split = r.steps.flatMap((s, i) =>
      Array.from({ length: best.counts[i]! }, () => ({
        ...s,
        stepDenominator: s.stepDenominator * best.counts[i]!,
      })),
    );
    const remaining = r.maxWork - c.baseProof.requiredWork;
    if (remaining < 1) return mismatch('Original combined midpoint proof work insufficient');
    const refined = verifyPassiveMidpointPiecewiseError(
      { ...r, steps: split, maxWork: remaining },
      c.refinedProof,
    );
    if (
      !refined.certificate ||
      c.proofWork !== c.baseProof.requiredWork + c.refinedProof.requiredWork ||
      JSON.stringify(refined.certificate.cumulativeOperatorNormErrorUpper) !== JSON.stringify(error)
    )
      return mismatch('Original refined midpoint proof or combined work differs');
    return {
      status: 'verified-heterogeneous-passive-midpoint-resource-optimum' as const,
      certificate: {
        counts: best.counts,
        totalSubsteps: best.total,
        totalTicks: String(best.ticks),
        qubitTicks: String(best.volume),
        peakPhysicalQubits: peak,
        errorUpper: error,
        independentTransitions: transitions,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
