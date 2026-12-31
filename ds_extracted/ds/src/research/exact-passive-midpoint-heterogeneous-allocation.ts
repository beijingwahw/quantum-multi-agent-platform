import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyPassiveMidpointPiecewiseError } from './exact-passive-midpoint-error.js';
import type { PassiveMidpointAllocationRequest } from './exact-passive-midpoint-allocation.js';
export interface PassiveMidpointHeterogeneousAllocationRequest extends PassiveMidpointAllocationRequest {
  readonly intervalCosts: ReadonlyArray<{
    readonly ticks: number;
    readonly physicalQubits: number;
  }>;
  readonly maximumTicks: number;
  readonly maximumQubitTicks: number;
  readonly maximumPhysicalQubits: number;
  readonly maxDynamicStates: number;
  readonly maxDynamicTransitions: number;
}
type State = {
  counts: number[];
  total: number;
  ticks: bigint;
  volume: bigint;
  error: SignedRational;
};
/** Sparse exact DP for serialized equal subdivisions with heterogeneous
 * caller-declared additive cost. Keep the smallest error for each exact
 * (count,ticks,volume) state, then optimize volume/time/count/error. */
export function allocateHeterogeneousPassiveMidpointSteps(
  input: PassiveMidpointHeterogeneousAllocationRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-declared-heterogeneous-serial-midpoint-finite-subdivision-class' as const;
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
    r.intervalCosts.some((c) => !safe(c.ticks, 1) || !safe(c.physicalQubits, 1))
  )
    throw new RangeError('Invalid declared heterogeneous midpoint allocation model');
  const base = certifyPassiveMidpointPiecewiseError(r);
  if (!base.certificate)
    return { status: 'original-midpoint-proof-withheld' as const, scope, certificate: null };
  if (r.intervalCosts.some((c) => c.physicalQubits > r.maximumPhysicalQubits))
    return {
      status: 'declared-heterogeneous-caps-insufficient' as const,
      scope,
      certificate: null,
    };
  const a = boundedComplexRational(r.maxRationalBits),
    tol = a.f(BigInt(r.toleranceNumerator), BigInt(r.toleranceDenominator));
  const coefficients = base.certificate.perStep.map((step, i) => {
    const norm = a.f(
        BigInt(step.generatorNormUpper.numerator),
        BigInt(step.generatorNormUpper.denominator),
      ),
      duration = r.steps[i]!;
    const x = a.scale(norm, BigInt(duration.stepNumerator), BigInt(duration.stepDenominator));
    return a.scale(a.mul(a.mul(x, x), x), 5n, 12n);
  });
  const lex = (x: readonly number[], y: readonly number[]) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
    return 0;
  };
  const compareBig = (x: bigint, y: bigint) => (x < y ? -1 : x > y ? 1 : 0);
  const compareError = (x: State, y: State) =>
    compareBig(a.sub(x.error, y.error).n, 0n) || lex(x.counts, y.counts);
  const cmp = (x: State, y: State) =>
    compareBig(x.volume, y.volume) ||
    compareBig(x.ticks, y.ticks) ||
    x.total - y.total ||
    compareError(x, y);
  let dp: State[] = [{ counts: [], total: 0, ticks: 0n, volume: 0n, error: a.f(0n) }],
    transitions = 0,
    largestLayer = 1;
  for (const [i, v] of coefficients.entries()) {
    const cost = r.intervalCosts[i]!,
      t = BigInt(cost.ticks),
      q = t * BigInt(cost.physicalQubits),
      cap = Math.min(r.maxSubsteps, Math.floor(1000000 / r.steps[i]!.stepDenominator));
    const next = new Map<string, State>();
    for (const state of dp)
      for (
        let n = 1;
        n <= cap && state.total + n + (coefficients.length - i - 1) <= r.maxSubsteps;
        n++
      ) {
        if (++transitions > r.maxDynamicTransitions)
          return {
            status: 'heterogeneous-dynamic-work-withheld' as const,
            scope,
            certificate: null,
          };
        const nextTicks = state.ticks + BigInt(n) * t,
          nextVolume = state.volume + BigInt(n) * q;
        if (nextTicks > BigInt(r.maximumTicks) || nextVolume > BigInt(r.maximumQubitTicks))
          continue;
        const error = a.add(state.error, a.scale(v, 1n, BigInt(n) ** 2n));
        if (a.sub(error, tol).n > 0n) continue;
        const candidate = {
          counts: [...state.counts, n],
          total: state.total + n,
          ticks: nextTicks,
          volume: nextVolume,
          error,
        };
        const key = [candidate.total, candidate.ticks, candidate.volume].join(':');
        const old = next.get(key);
        if (!old) {
          if (next.size >= r.maxDynamicStates)
            return {
              status: 'heterogeneous-dynamic-work-withheld' as const,
              scope,
              certificate: null,
            };
          next.set(key, candidate);
        } else if (compareError(candidate, old) < 0) next.set(key, candidate);
      }
    dp = [...next.values()];
    largestLayer = Math.max(largestLayer, dp.length);
  }
  const best = dp.sort(cmp)[0];
  if (!best)
    return {
      status: 'declared-heterogeneous-caps-insufficient' as const,
      scope,
      certificate: null,
    };
  const split = r.steps.flatMap((s, i) =>
    Array.from({ length: best.counts[i]! }, () => ({
      ...s,
      stepDenominator: s.stepDenominator * best.counts[i]!,
    })),
  );
  const remaining = r.maxWork - base.requiredWork;
  if (remaining < 1)
    return { status: 'refined-midpoint-proof-withheld' as const, scope, certificate: null };
  const refined = certifyPassiveMidpointPiecewiseError({ ...r, steps: split, maxWork: remaining });
  if (!refined.certificate)
    return { status: 'refined-midpoint-proof-withheld' as const, scope, certificate: null };
  const errorUpper = serializeSignedRational(best.error);
  if (
    JSON.stringify(errorUpper) !==
    JSON.stringify(refined.certificate.cumulativeOperatorNormErrorUpper)
  )
    throw new Error('Original heterogeneous refined bound mismatch');
  return {
    status: 'certified-declared-heterogeneous-passive-midpoint-allocation' as const,
    scope,
    producerDiagnostics: { dynamicTransitions: transitions, largestDynamicLayer: largestLayer },
    certificate: {
      counts: best.counts,
      totalSubsteps: best.total,
      totalTicks: String(best.ticks),
      qubitTicks: String(best.volume),
      peakPhysicalQubits: Math.max(...r.intervalCosts.map((c) => c.physicalQubits)),
      errorUpper,
      baseProof: base,
      refinedProof: refined,
      proofWork: base.requiredWork + refined.requiredWork,
      hardwareExecuted: false as const,
    },
  };
}
