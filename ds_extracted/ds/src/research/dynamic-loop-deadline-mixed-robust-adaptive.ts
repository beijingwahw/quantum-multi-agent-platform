import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyDynamicLoopDeadlineRobustAdaptive,
  type DynamicLoopDeadlineRobustAdaptiveRequest,
} from './dynamic-loop-deadline-robust-adaptive.js';
import { verifyDynamicLoopDeadlineRobustAdaptive } from './dynamic-loop-deadline-robust-adaptive-replay.js';
export interface DynamicLoopDeadlineMixedRobustAdaptiveRequest {
  readonly deterministic: DynamicLoopDeadlineRobustAdaptiveRequest;
  readonly maximumBasisWork: number;
}
type Q = SignedRational;
/** Exact finite zero-sum extension: privately sample a complete deterministic lookup
 * once before observing any outcomes. Scenario is fixed independently of that sample.
 * A matching primal/dual rational witness proves optimality without trusting basis enumeration. */
export function certifyDynamicLoopDeadlineMixedRobustAdaptive(
  input: DynamicLoopDeadlineMixedRobustAdaptiveRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-fixed-scenario-private-mixed-adaptive-dynamic-loop-deadline' as const;
  if (
    !Number.isSafeInteger(r.maximumBasisWork) ||
    r.maximumBasisWork < 1 ||
    r.maximumBasisWork > 100000000
  )
    throw new RangeError('Invalid mixed robust adaptive basis work');
  const proof = certifyDynamicLoopDeadlineRobustAdaptive(r.deterministic),
    replay = verifyDynamicLoopDeadlineRobustAdaptive(r.deterministic, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'mixed-robust-adaptive-deterministic-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(r.deterministic.adaptive.model.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: Q, y: Q) => x.n * y.d - y.n * x.d,
    div = (x: Q, y: Q) => A.f(x.n * y.d * (y.n < 0n ? -1n : 1n), x.d * (y.n < 0n ? -y.n : y.n)),
    pay = proof.certificate.rows.map((x) => x.successByScenario.map((y) => parse(y.success))),
    transpose = pay[0]!.map((_, i) => pay.map((row) => A.sub(one, row[i]!)));
  let used = 0;
  function* combinations(
    n: number,
    k: number,
    start = 0,
    prefix: number[] = [],
  ): Generator<number[]> {
    if (k === 0) {
      yield prefix;
      return;
    }
    for (let i = start; i <= n - k; i++) yield* combinations(n, k - 1, i + 1, [...prefix, i]);
  }
  function solve(M: Q[][]): Q[] | null {
    const n = M.length;
    for (let j = 0; j < n; j++) {
      const i = M.findIndex((row, k) => k >= j && row[j]!.n !== 0n);
      if (i < 0) return null;
      [M[i], M[j]] = [M[j]!, M[i]!];
      const pivot = M[j]![j]!;
      M[j] = M[j]!.map((x) => div(x, pivot));
      for (let k = 0; k < n; k++) {
        if (k === j) continue;
        const factor = M[k]![j]!;
        if (factor.n !== 0n) M[k] = M[k]!.map((x, l) => A.sub(x, A.mul(factor, M[j]![l]!)));
      }
    }
    return M.map((row) => row[n]!);
  }
  function maximize(matrix: Q[][]) {
    const n = matrix.length,
      m = matrix[0]!.length;
    let best: { support: number[]; weights: Q[]; value: Q; values: Q[] } | null = null;
    for (let k = 1; k <= Math.min(n, m); k++)
      for (const support of combinations(n, k))
        for (const active of combinations(m, k)) {
          const charge = (k + 1) ** 3 + k * m;
          if (used + charge > r.maximumBasisWork) return { best, complete: false };
          used += charge;
          const v = solve([
            [...support.map(() => one), zero, one],
            ...active.map((j) => [...support.map((i) => matrix[i]![j]!), A.neg(one), zero]),
          ]);
          if (!v) continue;
          const weights = v.slice(0, k),
            value = v[k]!;
          if (weights.some((x) => x.n < 0n) || value.n < 0n || cmp(value, one) > 0n) continue;
          const values = Array.from({ length: m }, (_, j) =>
            support.reduce((sum, i, l) => A.add(sum, A.mul(weights[l]!, matrix[i]![j]!)), zero),
          );
          if (values.some((x) => cmp(x, value) < 0n)) continue;
          if (!best || cmp(value, best.value) > 0n) best = { support, weights, value, values };
        }
    return { best, complete: true };
  }
  try {
    const primal = maximize(pay),
      dual = maximize(transpose);
    if (!primal.best || !dual.best || cmp(primal.best.value, A.sub(one, dual.best.value)) !== 0n)
      return {
        status: 'mixed-robust-adaptive-basis-work-withheld' as const,
        scope,
        certificate: null,
      };
    const p = primal.best,
      d = dual.best,
      target = parse(r.deterministic.minimumWorstScenarioSuccess);
    return {
      status: 'certified-optimal-finite-scenario-mixed-robust-adaptive-deadline' as const,
      scope,
      certificate: {
        deterministicProof: proof,
        independentDeterministicReplay: replay,
        privateLookupMixture: p.support.map((policyIndex, i) => ({
          policyIndex,
          weight: serializeSignedRational(p.weights[i]!),
        })),
        dualScenarioMixture: d.support.map((scenarioIndex, i) => ({
          scenarioIndex,
          weight: serializeSignedRational(d.weights[i]!),
        })),
        guaranteedSuccessByScenario: p.values.map(serializeSignedRational),
        maximumWorstScenarioSuccess: serializeSignedRational(p.value),
        minimumSuccessEstablishedInEveryDeclaredScenario: cmp(p.value, target) >= 0n,
        basisWorkUsed: used,
        completePrimalBasisEnumeration: primal.complete,
        completeDualBasisEnumeration: dual.complete,
        fixedScenarioIndependentOfPrivateSampleRequired: true as const,
        adaptiveAdversaryGuaranteeEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'mixed-robust-adaptive-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
