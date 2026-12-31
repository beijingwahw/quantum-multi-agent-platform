/** Exact bounded integer QUBO penalty calibration, inspired by
 * arXiv:2612.46761v1 Cor.3.5/3.6 and Prop.3.7. Exhaustive classical
 * reference; strict inequalities include arbitrary tie breaking. */
export interface LexicographicQuboCriterion {
  readonly id: string;
  readonly constant: number;
  readonly linear: readonly number[];
  readonly couplings: ReadonlyArray<{
    readonly i: number;
    readonly j: number;
    readonly coefficient: number;
  }>;
}
export interface LexicographicQuboRequest {
  readonly variables: number;
  /** Highest priority first, original cost last; all minimized. */
  readonly criteria: readonly LexicographicQuboCriterion[];
  /** Declared additive error tolerance in final scalar energy units. */
  readonly additiveTolerance: number;
  readonly maxStates: number;
  readonly maxWork: number;
  readonly maxWeightedSolves: number;
}
interface Fraction {
  n: bigint;
  d: bigint;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const rational = (n: bigint, d: bigint): Fraction => {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};
const cmp = (a: Fraction, b: Fraction) => a.n * b.d - b.n * a.d;
const floor = (a: Fraction) => (a.n >= 0n ? a.n / a.d : -((-a.n + a.d - 1n) / a.d));
export interface LexicographicQuboRational {
  readonly numerator: string;
  readonly denominator: string;
}
const wire = (a: Fraction): LexicographicQuboRational => ({
  numerator: a.n.toString(),
  denominator: a.d.toString(),
});
const bounded = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
export function calibrateLexicographicQubo(r: LexicographicQuboRequest) {
  if (
    !bounded(r.variables, 1, 16) ||
    !bounded(r.criteria.length, 2, 8) ||
    !bounded(r.additiveTolerance, 0, 1_000_000_000) ||
    !bounded(r.maxStates, 1, 65536) ||
    !bounded(r.maxWork, 1, 50_000_000) ||
    !bounded(r.maxWeightedSolves, 0, 128)
  )
    throw new RangeError('Invalid bounded lexicographic QUBO request');
  const ids = new Set<string>(),
    coefficient = (v: number) => bounded(v, -1_000_000_000, 1_000_000_000);
  for (const c of r.criteria) {
    if (
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      c.id.length > 128 ||
      ids.has(c.id) ||
      !coefficient(c.constant) ||
      c.linear.length !== r.variables ||
      Array.from(c.linear).some((v) => !coefficient(v)) ||
      c.couplings.length > (r.variables * (r.variables - 1)) / 2
    )
      throw new RangeError('Invalid lexicographic criterion');
    ids.add(c.id);
    const pairs = new Set<string>();
    for (const e of c.couplings) {
      const key = e.i + ':' + e.j;
      if (
        !bounded(e.i, 0, r.variables - 1) ||
        !bounded(e.j, 0, r.variables - 1) ||
        e.i >= e.j ||
        pairs.has(key) ||
        !coefficient(e.coefficient)
      )
        throw new RangeError('Invalid lexicographic QUBO coupling');
      pairs.add(key);
    }
  }
  const N = 1 << r.variables;
  if (N > r.maxStates) throw new RangeError('Lexicographic QUBO state budget exceeded');
  let work = 0,
    weightedSolves = 0;
  function charge(n: number) {
    work += n;
    if (work > r.maxWork) throw new RangeError('Lexicographic QUBO work budget exceeded');
  }
  const values = r.criteria.map((c) => {
    const linear = Array.from(c.linear, BigInt),
      edges = c.couplings.map((e) => ({ ...e, coefficient: BigInt(e.coefficient) }));
    charge(N * (linear.length + edges.length + 1));
    return Array.from({ length: N }, (_, mask) => {
      let v = BigInt(c.constant);
      for (const [i, a] of linear.entries()) if (mask & (1 << i)) v += a;
      for (const e of edges) if (mask & (1 << e.i) && mask & (1 << e.j)) v += e.coefficient;
      return v;
    });
  });
  let G = [...values[0]!],
    weights = [1n],
    previous = 0;
  let offset = 0n;
  for (let i = 1; i < N; i++) if (G[i]! < G[previous]!) previous = i;
  const epsilon = BigInt(r.additiveTolerance);
  const stages = [];
  for (let k = 1; k < values.length; k++) {
    charge((k + 3) * N);
    const F = values[k]!,
      gstar = G[previous]!;
    let best = previous;
    for (let x = 0; x < N; x++) if (G[x] === gstar && F[x]! < F[best]!) best = x;
    const bstar = F[best]!;
    let critical: Fraction | null = null;
    let criticalState: number | null = null;
    for (let x = 0; x < N; x++) {
      const d = G[x]! - gstar;
      if (d === 0n) continue;
      if (d < 0n) throw new Error('Earlier lexicographic optimum was lost');
      const q = rational(bstar - F[x]! + epsilon, d);
      if (critical === null || cmp(q, critical) > 0n) {
        critical = q;
        criticalState = x;
      }
    }
    const weight = critical === null ? 1n : floor(critical) + 1n > 1n ? floor(critical) + 1n : 1n;
    // Replay the paper's exact one-directional breakpoint search with a
    // valid (possibly loose) reference, deliberately breaking energy ties
    // towards the worse primary value. This trace is distinct from the
    // direct robust-ratio certificate above and can exhaust its own cap.
    let lambda: Fraction = { n: 1n, d: 1n },
      traceStatus: 'complete' | 'budget-exhausted' = 'budget-exhausted';
    const trace: Array<{
      weight: LexicographicQuboRational;
      state: number;
      primaryGap: string;
      secondary: string;
    }> = [];
    const reference = F[previous]!;
    while (weightedSolves < r.maxWeightedSolves) {
      weightedSolves++;
      charge(N);
      let selected = 0,
        energy = lambda.n * (G[0]! - gstar) + lambda.d * F[0]!;
      for (let x = 1; x < N; x++) {
        const v = lambda.n * (G[x]! - gstar) + lambda.d * F[x]!;
        if (v < energy || (v === energy && G[x]! > G[selected]!)) {
          selected = x;
          energy = v;
        }
      }
      const d = G[selected]! - gstar;
      trace.push({
        weight: wire(lambda),
        state: selected,
        primaryGap: d.toString(),
        secondary: F[selected]!.toString(),
      });
      if (d === 0n) {
        if (F[selected] !== bstar) throw new Error('Exact weighted endpoint mismatch');
        traceStatus = 'complete';
        break;
      }
      const breakpoint = rational(reference - F[selected]!, d);
      if (cmp(breakpoint, lambda) < 0n) throw new Error('Invalid descending exact breakpoint');
      lambda = cmp(breakpoint, lambda) === 0n ? { n: floor(lambda) + 1n, d: 1n } : breakpoint;
    }
    G = G.map((v, x) => weight * (v - gstar) + F[x]!);
    offset = weight * (offset - gstar);
    weights = weights.map((w) => w * weight).concat(1n);
    let minBad: bigint | null = null,
      minSecondaryGap: bigint | null = null;
    for (let x = 0; x < N; x++) {
      const gap = G[x]! - bstar;
      if (gap < 0n) throw new Error('Strict lexicographic scalarization invariant failed');
      // Classification via original prefix criteria, independent of aggregate.
      let differs = false;
      for (let j = 0; j < k; j++)
        if (values[j]![x] !== values[j]![best]) {
          differs = true;
          break;
        }
      if (differs) {
        if (minBad === null || gap < minBad) minBad = gap;
      } else if (gap > 0n && (minSecondaryGap === null || gap < minSecondaryGap))
        minSecondaryGap = gap;
    }
    if (minBad !== null && minBad <= epsilon)
      throw new Error('Robust priority separation failed exact replay');
    stages.push({
      criterion: r.criteria[k]!.id,
      strictIntegerMultiplier: weight.toString(),
      robustCriticalWeight: critical ? wire(critical) : null,
      criticalState,
      minimumEarlierPriorityViolationGap: minBad?.toString() ?? null,
      minimumSamePrefixCostGap: minSecondaryGap?.toString() ?? null,
      everyToleranceResponseLexOptimal: minSecondaryGap === null || minSecondaryGap > epsilon,
      exactBreakpointTraceStatus: traceStatus,
      exactBreakpointTrace: trace,
    });
    previous = best;
  }
  const weightedLinear = new Array<bigint>(r.variables).fill(0n),
    weightedCouplings = new Map<string, bigint>();
  let constant = offset;
  for (const [k, c] of r.criteria.entries()) {
    const w = weights[k]!;
    constant += w * BigInt(c.constant);
    for (const [i, v] of c.linear.entries()) weightedLinear[i]! += w * BigInt(v);
    for (const e of c.couplings) {
      const key = e.i + ':' + e.j;
      weightedCouplings.set(key, (weightedCouplings.get(key) ?? 0n) + w * BigInt(e.coefficient));
    }
  }
  let near = 0;
  for (const e of G) if (e - G[previous]! <= epsilon) near++;
  return {
    state: previous,
    lexicographicMinimum: values.map((v) => v[previous]!.toString()),
    weights: weights.map(String),
    weightedQubo: {
      constant: constant.toString(),
      linear: weightedLinear.map(String),
      couplings: [...weightedCouplings]
        .filter(([, v]) => v !== 0n)
        .map(([key, v]) => ({
          i: Number(key.split(':')[0]),
          j: Number(key.split(':')[1]),
          coefficient: v.toString(),
        })),
    },
    stages,
    nearOptimalStates: near,
    states: N,
    weightedSolves,
    work,
    scope: 'exact-classical-bounded-priority-and-additive-gap-not-annealer-performance' as const,
  };
}
