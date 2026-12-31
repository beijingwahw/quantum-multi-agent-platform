import { exactBinary64Units } from '../utils/exact-binary64.js';
import type { LexicographicQuboCriterion } from './lexicographic-qubo-calibration.js';
export interface DyadicLexicographicQuboRequest {
  readonly variables: number;
  readonly criteria: readonly LexicographicQuboCriterion[];
  readonly additiveTolerance: number;
  readonly maximumStates: number;
  readonly maximumWork: number;
  readonly maximumIntegerBits: number;
}
type Ratio = { n: bigint; d: bigint };
const floor = (q: Ratio) => (q.n >= 0n ? q.n / q.d : -((-q.n + q.d - 1n) / q.d));
const gcd = (a: bigint, b: bigint) => {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
/** Exact finite binary64-value lexicographic calibration. Treat every
 * coefficient as an exact dyadic (units of 2^-1074); no host rounded
 * combined coefficient or analog precision claim is made. */
export function certifyDyadicLexicographicQubo(input: DyadicLexicographicQuboRequest) {
  const r = structuredClone(input),
    scope = 'exact-dyadic-value-bounded-lexicographic-QUBO-calibration' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    coefficient = (x: number) => Number.isFinite(x) && Math.abs(x) <= 1e12;
  if (
    !safe(r.variables, 1, 16) ||
    !safe(r.criteria.length, 2, 8) ||
    !coefficient(r.additiveTolerance) ||
    r.additiveTolerance < 0 ||
    !safe(r.maximumStates, 1, 65536) ||
    !safe(r.maximumWork, 1, 100000000) ||
    !safe(r.maximumIntegerBits, 1, 16384)
  )
    throw new RangeError('Invalid exact dyadic lexicographic request');
  const N = 2 ** r.variables,
    ids = new Set<string>();
  let work = 0;
  for (const c of r.criteria) {
    if (
      !c.id.trim() ||
      c.id.length > 128 ||
      ids.has(c.id) ||
      !coefficient(c.constant) ||
      c.linear.length !== r.variables ||
      c.linear.some((x) => !coefficient(x)) ||
      c.couplings.length > (r.variables * (r.variables - 1)) / 2
    )
      throw new RangeError('Invalid dyadic criterion');
    ids.add(c.id);
    const seen = new Set<string>();
    for (const e of c.couplings) {
      const key = e.i + ':' + e.j;
      if (
        !safe(e.i, 0, r.variables - 1) ||
        !safe(e.j, 0, r.variables - 1) ||
        e.i >= e.j ||
        seen.has(key) ||
        !coefficient(e.coefficient)
      )
        throw new RangeError('Invalid dyadic coupling');
      seen.add(key);
    }
    work += N * (1 + c.linear.length + c.couplings.length);
  }
  work += N * r.criteria.length * (r.criteria.length + 5);
  if (N > r.maximumStates || work > r.maximumWork)
    return { status: 'dyadic-lexicographic-work-withheld' as const, scope, certificate: null };
  const check = (x: bigint) => {
    if ((x < 0n ? -x : x).toString(2).length > r.maximumIntegerBits)
      throw new RangeError('Dyadic integer budget exceeded');
    return x;
  };
  try {
    const eps = check(exactBinary64Units(r.additiveTolerance)),
      values = r.criteria.map((c) => {
        const constant = check(exactBinary64Units(c.constant)),
          linear = c.linear.map((x) => check(exactBinary64Units(x))),
          edges = c.couplings.map((e) => ({
            ...e,
            units: check(exactBinary64Units(e.coefficient)),
          }));
        return Array.from({ length: N }, (_, mask) =>
          check(
            constant +
              linear.reduce((s, x, i) => s + (((mask >> i) & 1) !== 0 ? x : 0n), 0n) +
              edges.reduce(
                (s, x) =>
                  s + (((mask >> x.i) & 1) !== 0 && ((mask >> x.j) & 1) !== 0 ? x.units : 0n),
                0n,
              ),
          ),
        );
      });
    let weights = [1n],
      aggregate = [...values[0]!],
      offset = 0n,
      previous = 0;
    for (let x = 1; x < N; x++) if (aggregate[x]! < aggregate[previous]!) previous = x;
    const stages = [];
    for (let k = 1; k < values.length; k++) {
      const F = values[k]!,
        gstar = aggregate[previous]!;
      let best = previous;
      for (let x = 0; x < N; x++) if (aggregate[x] === gstar && F[x]! < F[best]!) best = x;
      let critical: Ratio | null = null,
        criticalState: number | null = null;
      for (let x = 0; x < N; x++) {
        const d = aggregate[x]! - gstar;
        if (d < 0n) throw new Error('Exact prior priority lost');
        if (d === 0n) continue;
        const n = check(F[best]! - F[x]! + eps),
          g = gcd(n, d),
          q = { n: n / g, d: d / g };
        if (!critical || q.n * critical.d > critical.n * q.d) {
          critical = q;
          criticalState = x;
        }
      }
      const weight = check(
        critical === null ? 1n : floor(critical) + 1n > 1n ? floor(critical) + 1n : 1n,
      );
      weights = [...weights.map((x) => check(x * weight)), 1n];
      offset = check(weight * (offset - gstar));
      aggregate = aggregate.map((x, i) => check(weight * (x - gstar) + F[i]!));
      let bad: bigint | null = null,
        secondary: bigint | null = null;
      for (let x = 0; x < N; x++) {
        const gap = aggregate[x]! - aggregate[best]!;
        if (gap < 0n) throw new Error('Dyadic strict scalar minimum invariant');
        const differs = values.slice(0, k).some((v) => v[x] !== v[best]);
        if (differs) {
          if (bad === null || gap < bad) bad = gap;
        } else if (gap > 0n && (secondary === null || gap < secondary)) secondary = gap;
      }
      if (bad !== null && bad <= eps) throw new Error('Dyadic robust priority gap invariant');
      stages.push({
        criterion: r.criteria[k]!.id,
        strictIntegerMultiplier: String(weight),
        criticalState,
        robustCriticalMultiplier: critical
          ? { numerator: String(critical.n), denominator: String(critical.d) }
          : null,
        minimumEarlierPriorityViolationGapUnits: bad === null ? null : String(bad),
        minimumSamePrefixCostGapUnits: secondary === null ? null : String(secondary),
        everyToleranceResponseLexOptimal: secondary === null || secondary > eps,
      });
      previous = best;
    }
    const linear = Array<bigint>(r.variables).fill(0n),
      couplings = new Map<string, bigint>();
    let constant = offset;
    for (const [i, c] of r.criteria.entries()) {
      const w = weights[i]!;
      constant = check(constant + w * exactBinary64Units(c.constant));
      for (const [j, v] of c.linear.entries())
        linear[j] = check(linear[j]! + w * exactBinary64Units(v));
      for (const e of c.couplings) {
        const key = e.i + ':' + e.j;
        couplings.set(
          key,
          check((couplings.get(key) ?? 0n) + w * exactBinary64Units(e.coefficient)),
        );
      }
    }
    return {
      status: 'certified-dyadic-lexicographic-QUBO-calibration' as const,
      scope,
      certificate: {
        state: previous,
        lexicographicMinimumUnits: values.map((v) => String(v[previous]!)),
        weights: weights.map(String),
        weightedQuboUnits: {
          unitExponent: -1074 as const,
          constant: String(constant),
          linear: linear.map(String),
          couplings: [...couplings].flatMap(([key, v]) =>
            v === 0n
              ? []
              : [
                  {
                    i: Number(key.split(':')[0]),
                    j: Number(key.split(':')[1]),
                    coefficient: String(v),
                  },
                ],
          ),
        },
        stages,
        nearOptimalStates: aggregate.filter((x) => x - aggregate[previous]! <= eps).length,
        states: N,
        declaredAdditiveToleranceUnits: String(eps),
        hostRoundedEnergyGuaranteeEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('Dyadic integer budget exceeded'))
      return {
        status: 'dyadic-lexicographic-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
