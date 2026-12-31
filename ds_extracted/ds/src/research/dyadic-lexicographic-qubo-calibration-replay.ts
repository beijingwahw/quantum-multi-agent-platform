import type {
  DyadicLexicographicQuboRequest,
  certifyDyadicLexicographicQubo,
} from './dyadic-lexicographic-qubo-calibration.js';
export type DyadicLexicographicQuboReport = ReturnType<typeof certifyDyadicLexicographicQubo>;
function units(v: number) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, v, true);
  const lo = view.getUint32(0, true),
    hi = view.getUint32(4, true),
    e = (hi >>> 20) & 2047,
    significand = BigInt(hi & 0xfffff) * 4294967296n + BigInt(lo),
    n = e === 0 ? significand : (significand + 4503599627370496n) * 2n ** BigInt(e - 1);
  return hi >>> 31 === 0 ? n : -n;
}
type Ratio = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint) => {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const floor = (q: Ratio) => (q.n >= 0n ? q.n / q.d : -((-q.n + q.d - 1n) / q.d));
/** Decode coefficients independently using split little-endian words, derive
 * lex prefix optima and combine criterion units without scalar recurrence. */
export function verifyDyadicLexicographicQubo(
  input: DyadicLexicographicQuboRequest,
  claimed: DyadicLexicographicQuboReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    coefficient = (x: number) => Number.isFinite(x) && Math.abs(x) <= 1e12,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.variables, 1, 16) ||
    !safe(r.criteria.length, 2, 8) ||
    !coefficient(r.additiveTolerance) ||
    r.additiveTolerance < 0 ||
    !safe(r.maximumStates, 1, 65536) ||
    !safe(r.maximumWork, 1, 100000000) ||
    !safe(r.maximumIntegerBits, 1, 16384)
  )
    throw new RangeError('Invalid dyadic replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    N = 2 ** r.variables,
    ids = new Set<string>();
  let work = 0;
  for (const criterion of r.criteria) {
    if (
      !criterion.id.trim() ||
      criterion.id.length > 128 ||
      ids.has(criterion.id) ||
      !coefficient(criterion.constant) ||
      criterion.linear.length !== r.variables ||
      criterion.linear.some((x) => !coefficient(x)) ||
      criterion.couplings.length > (r.variables * (r.variables - 1)) / 2
    )
      throw new RangeError('Invalid dyadic replay criterion');
    ids.add(criterion.id);
    const pairs = new Set<string>();
    for (const e of criterion.couplings) {
      const k = e.i + ':' + e.j;
      if (
        !safe(e.i, 0, r.variables - 1) ||
        !safe(e.j, 0, r.variables - 1) ||
        e.i >= e.j ||
        pairs.has(k) ||
        !coefficient(e.coefficient)
      )
        throw new RangeError('Invalid replay dyadic coupling');
      pairs.add(k);
    }
    work += N * (1 + criterion.linear.length + criterion.couplings.length);
  }
  work += N * r.criteria.length * (r.criteria.length + 5);
  if (N > r.maximumStates || work > r.maximumWork)
    return mismatch('claimed dyadic population exceeds cap');
  const check = (x: bigint) => {
    if ((x < 0n ? -x : x).toString(2).length > r.maximumIntegerBits)
      throw new RangeError('Dyadic replay integer budget exceeded');
    return x;
  };
  try {
    const eps = check(units(r.additiveTolerance)),
      tuples = Array.from({ length: N }, (_, mask) => {
        const bits = Array.from({ length: r.variables }, (_, i) => BigInt((mask >> i) & 1));
        return r.criteria.map((x) =>
          check(
            check(units(x.constant)) +
              x.linear.reduce((sum, v, i) => sum + check(units(v)) * bits[i]!, 0n) +
              x.couplings.reduce(
                (sum, v) => sum + check(units(v.coefficient)) * bits[v.i]! * bits[v.j]!,
                0n,
              ),
          ),
        );
      }),
      lex = (x: bigint[], y: bigint[], k: number) => {
        for (let i = 0; i < k; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
        return 0;
      };
    let weights = [1n],
      offset = 0n,
      previous = 0;
    for (let x = 1; x < N; x++) if (lex(tuples[x]!, tuples[previous]!, 1) < 0) previous = x;
    let scalar = tuples.map((x) => x[0]!);
    const stages = [];
    for (let k = 1; k < r.criteria.length; k++) {
      let best = previous;
      for (let x = 0; x < N; x++)
        if (lex(tuples[x]!, tuples[previous]!, k) === 0 && tuples[x]![k]! < tuples[best]![k]!)
          best = x;
      let global = 0;
      for (let x = 1; x < N; x++) if (lex(tuples[x]!, tuples[global]!, k + 1) < 0) global = x;
      if (lex(tuples[global]!, tuples[best]!, k + 1) !== 0)
        return mismatch('independent prefix optimum differs');
      const gstar = scalar[previous]!;
      let critical: Ratio | null = null,
        criticalState: number | null = null;
      for (let x = 0; x < N; x++) {
        const delta = scalar[x]! - gstar;
        if (delta < 0n) return mismatch('earlier priority lost');
        if (delta === 0n) continue;
        const n = check(tuples[best]![k]! - tuples[x]![k]! + eps),
          g = gcd(n, delta),
          q = { n: n / g, d: delta / g };
        if (!critical || q.n * critical.d > critical.n * q.d) {
          critical = q;
          criticalState = x;
        }
      }
      const weight = check(
        critical === null ? 1n : floor(critical) + 1n > 1n ? floor(critical) + 1n : 1n,
      );
      weights = [...weights.map((w) => check(w * weight)), 1n];
      offset = check(weight * (offset - gstar));
      scalar = tuples.map((t) => check(weights.reduce((s, w, i) => s + w * t[i]!, offset)));
      let bad: bigint | null = null,
        secondary: bigint | null = null;
      for (let x = 0; x < N; x++) {
        const gap = scalar[x]! - scalar[best]!;
        if (gap < 0n) return mismatch('independent combined state energy minimum differs');
        if (lex(tuples[x]!, tuples[best]!, k) !== 0) {
          if (bad === null || gap < bad) bad = gap;
        } else if (gap > 0n && (secondary === null || gap < secondary)) secondary = gap;
      }
      if (bad !== null && bad <= eps) return mismatch('earlier-priority tolerance gap violated');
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
    for (const [i, v] of r.criteria.entries()) {
      const w = weights[i]!;
      constant = check(constant + w * units(v.constant));
      for (const [j, x] of v.linear.entries()) linear[j] = check(linear[j]! + w * units(x));
      for (const e of v.couplings) {
        const key = e.i + ':' + e.j;
        couplings.set(key, check((couplings.get(key) ?? 0n) + w * units(e.coefficient)));
      }
    }
    const polynomial = {
      unitExponent: -1074,
      constant: String(constant),
      linear: linear.map(String),
      couplings: [...couplings].flatMap(([k, x]) =>
        x === 0n
          ? []
          : [{ i: Number(k.split(':')[0]), j: Number(k.split(':')[1]), coefficient: String(x) }],
      ),
    };
    for (let x = 0; x < N; x++) {
      const energy =
        BigInt(polynomial.constant) +
        polynomial.linear.reduce((s, v, i) => s + (((x >> i) & 1) !== 0 ? BigInt(v) : 0n), 0n) +
        polynomial.couplings.reduce(
          (s, v) =>
            s + (((x >> v.i) & 1) !== 0 && ((x >> v.j) & 1) !== 0 ? BigInt(v.coefficient) : 0n),
          0n,
        );
      if (energy !== scalar[x]) return mismatch('exact combined coefficient energy differs');
    }
    const near = scalar.filter((x) => x - scalar[previous]! <= eps).length;
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.state,
        c.lexicographicMinimumUnits,
        c.weights,
        c.weightedQuboUnits,
        c.stages,
        c.nearOptimalStates,
        c.states,
        c.declaredAdditiveToleranceUnits,
        c.hostRoundedEnergyGuaranteeEstablished,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-dyadic-lexicographic-QUBO-calibration',
        'exact-dyadic-value-bounded-lexicographic-QUBO-calibration',
        previous,
        tuples[previous]!.map(String),
        weights.map(String),
        polynomial,
        stages,
        near,
        N,
        String(eps),
        false,
        false,
      ])
    )
      return mismatch('exact dyadic calibration, weighted polynomial or scope differs');
    return {
      status: 'verified-dyadic-lexicographic-QUBO-calibration' as const,
      certificate: {
        weights: weights.map(String),
        lexicographicMinimumUnits: tuples[previous]!.map(String),
        nearOptimalStates: near,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('Dyadic replay integer budget exceeded'))
      return {
        status: 'dyadic-lexicographic-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
