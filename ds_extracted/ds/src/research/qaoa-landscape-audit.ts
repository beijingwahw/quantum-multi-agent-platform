/** Matched grid decomposition and exact cost-layer binding inspired by
 * arXiv:2604.19426v3, Dec 29 correction. Uses supplied complete finite
 * count records; no hardware origin or bootstrap/dynamic drift claim. */
import { createHash } from 'node:crypto';
export interface QaoaLandscapePolynomial {
  readonly constant: number;
  readonly linear: readonly number[];
  readonly couplings: ReadonlyArray<{
    readonly i: number;
    readonly j: number;
    readonly coefficient: number;
  }>;
}
export interface QaoaLandscapePlan {
  readonly variables: number;
  readonly objective: QaoaLandscapePolynomial;
  readonly penalty: QaoaLandscapePolynomial;
  readonly grid: ReadonlyArray<{
    readonly id: string;
    readonly gamma: number;
    readonly beta: number;
  }>;
  readonly maxWork: number;
}
export interface QaoaCostLayer {
  /** Exact four-times coefficients of the actual declared cost Hamiltonian. */
  readonly fields4: readonly number[];
  readonly couplings4: ReadonlyArray<{
    readonly i: number;
    readonly j: number;
    readonly coefficient: number;
  }>;
}
export interface QaoaLandscapeCohort {
  readonly planDigest: string;
  readonly cohortId: string;
  readonly costLayer: QaoaCostLayer;
  readonly points: ReadonlyArray<{
    readonly id: string;
    readonly counts: ReadonlyArray<{ readonly state: number; readonly count: number }>;
  }>;
}
interface Rat {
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
function frac(n: bigint, d: bigint): Rat {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const cmp = (a: Rat, b: Rat) => a.n * b.d - b.n * a.d;
const sub = (a: Rat, b: Rat) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
const div = (a: Rat, b: Rat) => frac(a.n * b.d, a.d * b.n);
const wire = (x: Rat) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
const label = (x: string) =>
  typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
const coefficient = (x: number) => Number.isSafeInteger(x) && Math.abs(x) <= 1_000_000;
function compile(r: QaoaLandscapePlan) {
  if (
    !Number.isInteger(r.variables) ||
    r.variables < 1 ||
    r.variables > 16 ||
    r.grid.length < 2 ||
    r.grid.length > 256 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 50_000_000
  )
    throw new RangeError('Invalid bounded QAOA landscape plan');
  const n = r.variables,
    ids = new Set<string>();
  for (const p of r.grid) {
    if (
      !label(p.id) ||
      ids.has(p.id) ||
      !Number.isFinite(p.gamma) ||
      !Number.isFinite(p.beta) ||
      Math.abs(p.gamma) > 1e6 ||
      Math.abs(p.beta) > 1e6
    )
      throw new RangeError('Invalid or duplicate QAOA grid point');
    ids.add(p.id);
  }
  function normalize(p: QaoaLandscapePolynomial) {
    if (
      !coefficient(p.constant) ||
      p.linear.length !== n ||
      Array.from(p.linear).some((x) => !coefficient(x)) ||
      p.couplings.length > (n * (n - 1)) / 2
    )
      throw new RangeError('Invalid exact integer landscape polynomial');
    const m = new Map<string, bigint>();
    for (const c of p.couplings) {
      const key = c.i + ':' + c.j;
      if (
        !Number.isInteger(c.i) ||
        !Number.isInteger(c.j) ||
        c.i < 0 ||
        c.j >= n ||
        c.i >= c.j ||
        m.has(key) ||
        !coefficient(c.coefficient)
      )
        throw new RangeError('Invalid landscape polynomial coupling');
      m.set(key, BigInt(c.coefficient));
    }
    return { constant: BigInt(p.constant), linear: p.linear.map(BigInt), pairs: m };
  }
  const objective = normalize(r.objective),
    penalty = normalize(r.penalty);
  const fields = objective.linear.map((x, i) => -2n * (x + penalty.linear[i]!));
  const pairs = new Map(objective.pairs);
  for (const [k, v] of penalty.pairs) pairs.set(k, (pairs.get(k) ?? 0n) + v);
  for (const [k, v] of pairs) {
    if (v === 0n) {
      pairs.delete(k);
      continue;
    }
    const [i, j] = k.split(':').map(Number);
    fields[i!]! -= v;
    fields[j!]! -= v;
  }
  const expected = {
    fields4: fields.map(Number),
    couplings4: [...pairs]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({
        i: Number(k.split(':')[0]),
        j: Number(k.split(':')[1]),
        coefficient: Number(v),
      })),
  };
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        variables: n,
        objective: r.objective,
        penalty: r.penalty,
        grid: r.grid,
        expected,
      }),
    )
    .digest('hex');
  return { objective, penalty, expected, digest };
}
export function freezeQaoaLandscape(r: QaoaLandscapePlan) {
  const c = compile(r);
  return {
    digest: c.digest,
    expectedCostLayer: c.expected,
    scope: 'exact-declared-cost-layer-up-to-global-phase' as const,
  };
}
function validateLayer(actual: QaoaCostLayer, expected: QaoaCostLayer) {
  if (
    actual.fields4.length !== expected.fields4.length ||
    Array.from(actual.fields4).some((v, i) => v !== expected.fields4[i]) ||
    actual.couplings4.length !== expected.couplings4.length
  )
    throw new RangeError('QAOA cost layer differs from frozen Hamiltonian');
  const map = new Map<string, number>();
  for (const p of actual.couplings4) {
    const key = p.i + ':' + p.j;
    if (map.has(key)) throw new RangeError('Duplicate cost-layer coupling');
    map.set(key, p.coefficient);
  }
  if (expected.couplings4.some((p) => map.get(p.i + ':' + p.j) !== p.coefficient))
    throw new RangeError('QAOA cost layer differs from frozen Hamiltonian');
}
function span(xs: readonly Rat[]) {
  let lo = xs[0]!,
    hi = lo;
  for (const x of xs) {
    if (cmp(x, lo) < 0n) lo = x;
    if (cmp(x, hi) > 0n) hi = x;
  }
  return sub(hi, lo);
}
export function auditQaoaMatchedLandscape(
  r: QaoaLandscapePlan,
  ideal: QaoaLandscapeCohort,
  condition: QaoaLandscapeCohort,
) {
  const c = compile(r),
    N = 1 << r.variables;
  if (
    !label(ideal.cohortId) ||
    !label(condition.cohortId) ||
    ideal.cohortId === condition.cohortId ||
    ideal.planDigest !== c.digest ||
    condition.planDigest !== c.digest
  )
    throw new RangeError('Landscape cohorts must match the frozen model and be distinct');
  validateLayer(ideal.costLayer, c.expected);
  validateLayer(condition.costLayer, c.expected);
  let work = 0;
  function charge(n: number) {
    work += n;
    if (work > r.maxWork) throw new RangeError('QAOA landscape work budget exceeded');
  }
  function values(p: typeof c.objective) {
    const pairs = [...p.pairs].map(([k, q]) => ({ ij: k.split(':').map(Number), q }));
    charge(N * (p.linear.length + pairs.length + 1));
    return Array.from({ length: N }, (_, s) => {
      let e = p.constant;
      for (const [i, v] of p.linear.entries()) if (s & (1 << i)) e += v;
      for (const x of pairs) if (s & (1 << x.ij[0]!) && s & (1 << x.ij[1]!)) e += x.q;
      return e;
    });
  }
  const objective = values(c.objective),
    penalty = values(c.penalty);
  let optimum: bigint | null = null;
  for (const [i, v] of penalty.entries()) {
    if (v < 0n) throw new RangeError('Penalty is negative on a binary state');
    if (v === 0n && (optimum === null || objective[i]! < optimum)) optimum = objective[i]!;
  }
  if (optimum === null) throw new RangeError('Declared landscape has no feasible state');
  function rows(x: QaoaLandscapeCohort) {
    if (x.points.length !== r.grid.length)
      throw new RangeError('Incomplete matched landscape grid');
    const map = new Map(x.points.map((p) => [p.id, p]));
    if (map.size !== x.points.length) throw new RangeError('Duplicate landscape point');
    return r.grid.map((g) => {
      const p = map.get(g.id);
      if (!p || p.counts.length < 1 || p.counts.length > N)
        throw new RangeError('Missing landscape point counts');
      const seen = new Set<number>();
      let shots = 0n,
        feasible = 0n,
        obj = 0n,
        pen = 0n,
        validObj = 0n,
        opt = 0n,
        best: bigint | null = null;
      for (const { state, count } of p.counts) {
        charge(1);
        if (
          !Number.isInteger(state) ||
          state < 0 ||
          state >= N ||
          seen.has(state) ||
          !Number.isSafeInteger(count) ||
          count < 1 ||
          count > 100_000_000
        )
          throw new RangeError('Invalid landscape count record');
        seen.add(state);
        const m = BigInt(count);
        shots += m;
        const f = objective[state]!,
          v = penalty[state]!;
        obj += m * f;
        pen += m * v;
        if (v === 0n) {
          feasible += m;
          validObj += m * f;
          if (f === optimum) opt += m;
          if (best === null || f < best) best = f;
        }
      }
      if (shots > 100_000_000n) throw new RangeError('Landscape point shot budget exceeded');
      return {
        id: g.id,
        total: frac(obj + pen, shots),
        objective: frac(obj, shots),
        penalty: frac(pen, shots),
        feasible: frac(feasible, shots),
        conditionalObjective: feasible ? frac(validObj, feasible) : null,
        conditionalOptimal: feasible ? frac(opt, feasible) : null,
        bestFeasible: best?.toString() ?? null,
        shots: shots.toString(),
      };
    });
  }
  const a = rows(ideal),
    b = rows(condition);
  const compare = (x: readonly Rat[], y: readonly Rat[]) => {
    const s = span(x),
      t = span(y);
    return s.n === 0n ? null : wire(sub(frac(1n, 1n), div(t, s)));
  };
  const best = (x: typeof a) => {
    let min = x[0]!.total;
    for (const p of x) if (cmp(p.total, min) < 0n) min = p.total;
    return x.filter((p) => cmp(p.total, min) === 0n).map((p) => p.id);
  };
  function output(x: typeof a) {
    return x.map((v) => ({
      id: v.id,
      total: wire(v.total),
      objective: wire(v.objective),
      penalty: wire(v.penalty),
      feasible: wire(v.feasible),
      conditionalObjective: v.conditionalObjective ? wire(v.conditionalObjective) : null,
      conditionalOptimal: v.conditionalOptimal ? wire(v.conditionalOptimal) : null,
      bestFeasible: v.bestFeasible,
      shots: v.shots,
    }));
  }
  return {
    planDigest: c.digest,
    bestFeasibleObjective: optimum.toString(),
    compression: {
      total: compare(
        a.map((p) => p.total),
        b.map((p) => p.total),
      ),
      penalty: compare(
        a.map((p) => p.penalty),
        b.map((p) => p.penalty),
      ),
      objective: compare(
        a.map((p) => p.objective),
        b.map((p) => p.objective),
      ),
    },
    idealBestIds: best(a),
    conditionBestIds: best(b),
    ideal: output(a),
    condition: output(b),
    work,
    scope: 'matched-declared-Hamiltonian-finite-count-diagnostics-not-hardware-advantage' as const,
  };
}
