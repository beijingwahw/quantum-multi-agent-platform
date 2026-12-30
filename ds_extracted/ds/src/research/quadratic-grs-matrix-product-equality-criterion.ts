import { createHash } from 'node:crypto';
import {
  createQuadraticFiniteField,
  type QuadraticFiniteFieldRequest,
} from './quadratic-finite-field.js';
export interface QuadraticGrsConstituent {
  readonly evaluationPoints: readonly number[];
  readonly multipliers: readonly number[];
  readonly dimension: number;
}
export interface QuadraticGrsMatrixProductEqualityRequest {
  readonly field: QuadraticFiniteFieldRequest;
  readonly first: QuadraticGrsConstituent;
  readonly second: QuadraticGrsConstituent;
  readonly definingMatrix: ReadonlyArray<readonly number[]>;
  readonly maxMinimumSupports: number;
  readonly maxHalfAssignments: number;
}
/** General prime-quadratic two-GRS distance equality criterion. In odd
 * characteristic the two normalized choices are binary, not a linear
 * GF(p) span. Use exact half-subset syndrome collisions over GF(p²). */
export function certifyQuadraticGrsMatrixProductEquality(
  input: QuadraticGrsMatrixProductEqualityRequest,
) {
  const r = structuredClone(input),
    F = createQuadraticFiniteField(r.field),
    q = F.size,
    n = r.first.evaluationPoints.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    valid = (g: QuadraticGrsConstituent) =>
      g.evaluationPoints.length === n &&
      g.multipliers.length === n &&
      safe(g.dimension, 1, n) &&
      new Set(g.evaluationPoints).size === n &&
      g.evaluationPoints.every((x) => safe(x, 0, q - 1)) &&
      g.multipliers.every((x) => safe(x, 1, q - 1));
  if (
    !safe(n, 1, Math.min(q, 32)) ||
    !valid(r.first) ||
    !valid(r.second) ||
    r.definingMatrix.length !== 2 ||
    r.definingMatrix.some((row) => row.length !== 2 || row.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxMinimumSupports, 1, 1_000_000) ||
    !safe(r.maxHalfAssignments, 1, 20_000_000)
  )
    throw new RangeError('Invalid bounded quadratic GRS criterion');
  const [a, b] = r.definingMatrix[0]!,
    [c, d] = r.definingMatrix[1]!;
  if (a === 0 || b === 0 || F.subtract(F.multiply(a!, d!), F.multiply(b!, c!)) === 0)
    throw new RangeError('Non-NSC two-by-two matrix');
  const l0 = F.negate(F.multiply(c!, F.inverse(a!))),
    l1 = F.negate(F.multiply(d!, F.inverse(b!))),
    delta = F.subtract(l1, l0),
    d1 = n - r.first.dimension + 1,
    d2 = n - r.second.dimension + 1,
    lower = Math.min(2 * d1, d2),
    all = Array.from({ length: n }, (_, i) => i),
    scope = 'finite-quadratic-GRS-matrix-product-equality-half-syndrome-collision' as const;
  const G1 = Array.from({ length: r.first.dimension }, (_, i) =>
      r.first.evaluationPoints.map((x, j) => F.multiply(F.power(x, i), r.first.multipliers[j]!)),
    ),
    G2 = Array.from({ length: r.second.dimension }, (_, i) =>
      r.second.evaluationPoints.map((x, j) => F.multiply(F.power(x, i), r.second.multipliers[j]!)),
    ),
    G = [
      ...G1.map((row) => r.definingMatrix[0]!.flatMap((x) => row.map((v) => F.multiply(x, v)))),
      ...G2.map((row) => r.definingMatrix[1]!.flatMap((x) => row.map((v) => F.multiply(x, v)))),
    ],
    weights = r.first.evaluationPoints.map((x, j) =>
      F.inverse(
        r.first.evaluationPoints.reduce(
          (z, y, k) => (k === j ? z : F.multiply(z, F.subtract(x, y))),
          r.first.multipliers[j]!,
        ),
      ),
    ),
    H = Array.from({ length: n - r.first.dimension }, (_, i) =>
      r.first.evaluationPoints.map((x, j) => F.multiply(weights[j]!, F.power(x, i))),
    ),
    dot = (x: readonly number[], y: readonly number[]) =>
      x.reduce((s, a, i) => F.add(s, F.multiply(a, y[i]!)), 0),
    syn = (v: readonly number[]) => H.map((h) => dot(h, v)),
    prod = (x: readonly number[], y: readonly number[]) =>
      r.definingMatrix[0]!.flatMap((v, j) =>
        x.map((z, t) => F.add(F.multiply(v, z), F.multiply(r.definingMatrix[1]![j]!, y[t]!))),
      ),
    weight = (x: readonly number[]) => x.filter((v) => v !== 0).length;
  if (H.some((h) => G1.some((g) => dot(h, g) !== 0)))
    throw new Error('GRS dual orthogonality invariant');
  function minWord(g: QuadraticGrsConstituent, support: readonly number[]) {
    const S = new Set(support),
      zeros = all.filter((j) => !S.has(j));
    return all.map((j) =>
      S.has(j)
        ? zeros.reduce(
            (z, i) => F.multiply(z, F.subtract(g.evaluationPoints[j]!, g.evaluationPoints[i]!)),
            g.multipliers[j]!,
          )
        : 0,
    );
  }
  const add = (x: readonly number[], y: readonly number[]) => x.map((a, i) => F.add(a, y[i]!)),
    sub = (x: readonly number[], y: readonly number[]) => x.map((a, i) => F.subtract(a, y[i]!)),
    key = (v: readonly number[]) => v.reduce((z, x) => z * BigInt(q) + BigInt(x), 0n);
  function sums(cols: ReadonlyArray<readonly number[]>) {
    const vs: number[][] = [Array<number>(H.length).fill(0)];
    for (let i = 1; i < 2 ** cols.length; i++) {
      const bit = i & -i;
      vs.push(add(vs[i ^ bit]!, cols[31 - Math.clz32(bit)]!));
    }
    return vs;
  }
  type Witness = {
    support: number[];
    first: number[];
    second: number[];
    product: number[];
    choiceMask: string;
  };
  const state: { supports: number; half: number; exhausted: boolean; witness: Witness | null } = {
    supports: 0,
    half: 0,
    exhausted: false,
    witness: null,
  };
  if (2 * d1 <= d2) {
    const support = all.slice(0, d1),
      x = minWord(r.first, support),
      y = Array<number>(n).fill(0);
    state.witness = { support, first: x, second: y, product: prod(x, y), choiceMask: 'first-row' };
  } else {
    function visit(start: number, support: number[]) {
      if (support.length === d2) {
        const split = Math.floor(d2 / 2),
          work = 2 ** split + 2 ** (d2 - split);
        if (state.supports === r.maxMinimumSupports || state.half + work > r.maxHalfAssignments) {
          state.exhausted = true;
          return;
        }
        state.supports++;
        state.half += work;
        const y = minWord(r.second, support),
          base = y.map((v) => F.multiply(l0, v)),
          target = syn(base).map(F.negate),
          cols = support.map((j) => H.map((row) => F.multiply(row[j]!, F.multiply(delta, y[j]!)))),
          left = sums(cols.slice(0, split)),
          right = sums(cols.slice(split)),
          map = new Map<bigint, number>();
        left.forEach((v, i) => {
          const k = key(v);
          if (!map.has(k)) map.set(k, i);
        });
        for (const [i, v] of right.entries()) {
          const j = map.get(key(sub(target, v)));
          if (j === undefined) continue;
          const mask = BigInt(j) | (BigInt(i) << BigInt(split)),
            x = [...base];
          for (const [k, pos] of support.entries())
            if ((mask & (1n << BigInt(k))) !== 0n)
              x[pos] = F.add(x[pos]!, F.multiply(delta, y[pos]!));
          const z = prod(x, y);
          if (syn(x).some((v) => v !== 0) || weight(z) !== lower)
            throw new Error('Quadratic GRS syndrome witness invariant');
          state.witness = {
            support: [...support],
            first: x,
            second: y,
            product: z,
            choiceMask: mask.toString(),
          };
          return;
        }
        return;
      }
      for (let j = start; j <= n - (d2 - support.length); j++) {
        support.push(j);
        visit(j + 1, support);
        support.pop();
        if (state.witness !== null || Boolean(state.exhausted)) return;
      }
    }
    visit(0, []);
  }
  if (state.exhausted)
    return {
      status: 'quadratic-GRS-criterion-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const equality = state.witness !== null,
    ubWord = prod(minWord(r.first, all.slice(0, d1)), Array<number>(n).fill(0)),
    ub = weight(ubWord),
    lb = equality ? lower : lower + 1;
  if (ub !== 2 * d1 || lb > ub) throw new Error('Quadratic GRS distance bracket invariant');
  return {
    status: equality
      ? ('certified-quadratic-GRS-bound-equality' as const)
      : ('certified-quadratic-GRS-strict-improvement' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, H, l0, l1, state.witness, ubWord]))
        .digest('hex'),
      productGenerator: G,
      length: 2 * n,
      dimension: r.first.dimension + r.second.dimension,
      firstParityCheck: H,
      normalizedCoefficientChoices: [l0, l1],
      standardLowerBound: lower,
      certifiedLowerBound: lb,
      certifiedUpperBound: ub,
      exactClassicalDistance: equality ? lower : lb === ub ? ub : null,
      minimumSupportsChecked: state.supports,
      halfAssignmentsEvaluated: state.half,
      equalityWitness: state.witness,
      firstRowUpperWitness: ubWord,
      quantumDistanceEstablished: false as const,
    },
  };
}
