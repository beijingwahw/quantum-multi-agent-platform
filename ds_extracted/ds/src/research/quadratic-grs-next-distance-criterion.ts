import { createHash } from 'node:crypto';
import { createQuadraticFiniteField } from './quadratic-finite-field.js';
import {
  certifyQuadraticGrsMatrixProductEquality,
  type QuadraticGrsMatrixProductEqualityRequest,
} from './quadratic-grs-matrix-product-equality-criterion.js';
export interface QuadraticGrsNextDistanceRequest {
  readonly code: QuadraticGrsMatrixProductEqualityRequest;
  readonly maxOneDefectSupports: number;
  readonly maxNearMinimumWords: number;
  readonly maxHalfAssignments: number;
}
/** Decide whether a strict two-GRS bound d2+1 is attained.
 * A product word of that weight has either a minimum second word with
 * one exceptional position or a weight-(d2+1) second word with no
 * exceptional position. For the first case quotient the syndrome by the
 * exceptional coordinate's one-dimensional F(q²) span, avoiding a loop
 * over exceptional coefficients. The second case enumerates all possible
 * linear factors after the specified zeros, modulo global nonzero scaling. */
export function certifyQuadraticGrsNextDistance(input: QuadraticGrsNextDistanceRequest) {
  const r = structuredClone(input),
    code = r.code,
    F = createQuadraticFiniteField(code.field),
    q = F.size,
    n = code.first.evaluationPoints.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maxOneDefectSupports, 1, 1_000_000) ||
    !safe(r.maxNearMinimumWords, 1, 1_000_000) ||
    !safe(r.maxHalfAssignments, 1, 60_000_000)
  )
    throw new RangeError('Invalid bounded next GRS distance request');
  const scope = 'complete-bounded-two-GRS-next-distance-two-support-families' as const,
    criterion = certifyQuadraticGrsMatrixProductEquality(code);
  if (!criterion.certificate)
    return {
      status: 'next-distance-initial-criterion-withheld' as const,
      scope,
      certificate: null,
    };
  const c = criterion.certificate,
    d2 = n - code.second.dimension + 1;
  if (
    c.equalityWitness !== null ||
    c.standardLowerBound !== d2 ||
    c.certifiedLowerBound !== d2 + 1 ||
    c.certifiedUpperBound <= d2 + 1 ||
    code.second.dimension < 2
  )
    return { status: 'next-distance-criterion-not-applicable' as const, scope, certificate: null };
  const H = c.firstParityCheck,
    [l0, l1] = c.normalizedCoefficientChoices,
    delta = F.subtract(l1!, l0!),
    all = Array.from({ length: n }, (_, i) => i);
  if (q ** H.length > Number.MAX_SAFE_INTEGER || q > 49)
    return {
      status: 'next-distance-syndrome-key-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const addTable = Array.from({ length: q }, (_, a) =>
      Array.from({ length: q }, (_, b) => F.add(a, b)),
    ),
    subTable = Array.from({ length: q }, (_, a) =>
      Array.from({ length: q }, (_, b) => F.subtract(a, b)),
    ),
    mulTable = Array.from({ length: q }, (_, a) =>
      Array.from({ length: q }, (_, b) => F.multiply(a, b)),
    ),
    add = (x: readonly number[], y: readonly number[]) => x.map((v, j) => addTable[v]![y[j]!]!),
    sub = (x: readonly number[], y: readonly number[]) => x.map((v, j) => subTable[v]![y[j]!]!),
    mul = (a: number, b: number) => mulTable[a]![b]!,
    syndrome = (x: readonly number[]) =>
      H.map((row) => row.reduce((z, v, j) => addTable[z]![mul(v, x[j]!)]!, 0)),
    product = (x: readonly number[], y: readonly number[]) =>
      code.definingMatrix[0]!.flatMap((a, j) =>
        x.map((v, i) => addTable[mul(a, v)]![mul(code.definingMatrix[1]![j]!, y[i]!)]!),
      ),
    weight = (x: readonly number[]) => x.filter((v) => v !== 0).length,
    key = (v: readonly number[]) => v.reduce((z, x) => z * q + x, 0);
  type Witness = {
    kind: 'one-exception' | 'near-minimum';
    support: number[];
    first: number[];
    second: number[];
    product: number[];
  };
  const state: {
    supports: number;
    nearWords: number;
    half: number;
    exhausted: boolean;
    witness: Witness | null;
  } = { supports: 0, nearWords: 0, half: 0, exhausted: false, witness: null };
  function halfSolve(cols: ReadonlyArray<readonly number[]>, target: readonly number[]) {
    const split = Math.floor(cols.length / 2),
      left = cols.slice(0, split),
      right = cols.slice(split),
      cost = 2 ** left.length + 2 ** right.length;
    if (state.half + cost > r.maxHalfAssignments) {
      state.exhausted = true;
      return null;
    }
    state.half += cost;
    function sums(a: ReadonlyArray<readonly number[]>) {
      const out: number[][] = [Array<number>(target.length).fill(0)];
      for (let x = 1; x < 2 ** a.length; x++) {
        const bit = x & -x;
        out.push(add(out[x ^ bit]!, a[31 - Math.clz32(bit)]!));
      }
      return out;
    }
    const map = new Map<number, number>();
    sums(left).forEach((v, i) => {
      const k = key(v);
      if (!map.has(k)) map.set(k, i);
    });
    for (const [i, v] of sums(right).entries()) {
      const j = map.get(key(sub(target, v)));
      if (j !== undefined) return BigInt(j) | (BigInt(i) << BigInt(split));
    }
    return null;
  }
  function coreWord(support: readonly number[], root: number | null) {
    const S = new Set(support),
      zeros = all.filter((j) => !S.has(j)),
      g = code.second;
    return all.map((j) => {
      if (!S.has(j)) return 0;
      let v = zeros.reduce(
        (z, i) => mul(z, F.subtract(g.evaluationPoints[j]!, g.evaluationPoints[i]!)),
        g.multipliers[j]!,
      );
      if (root !== null) v = mul(v, F.subtract(g.evaluationPoints[j]!, root));
      return v;
    });
  }
  function admit(kind: Witness['kind'], support: readonly number[], x: number[], y: number[]) {
    const word = product(x, y);
    if (syndrome(x).some((v) => v !== 0) || weight(word) !== d2 + 1)
      throw new Error('GRS next-distance witness invariant');
    state.witness = { kind, support: [...support], first: x, second: y, product: word };
  }
  function oneException(support: readonly number[]) {
    if (state.supports === r.maxOneDefectSupports) {
      state.exhausted = true;
      return;
    }
    state.supports++;
    const y = coreWord(support, null),
      base = y.map((v) => mul(l0!, v)),
      s0 = syndrome(base),
      columns = support.map((j) => H.map((row) => mul(row[j]!, mul(delta, y[j]!))));
    for (const [index, pos] of support.entries()) {
      const direction = H.map((row) => mul(row[pos]!, y[pos]!)),
        pivot = direction.findIndex((x) => x !== 0);
      if (pivot < 0) throw new Error('GRS parity-check column cannot vanish');
      const inverse = F.inverse(direction[pivot]!),
        project = (v: readonly number[]) =>
          v
            .filter((_, i) => i !== pivot)
            .map((x, i) => {
              const j = i < pivot ? i : i + 1;
              return subTable[x]![mul(direction[j]!, mul(v[pivot]!, inverse))]!;
            }),
        rem = support.filter((_, i) => i !== index),
        projected = columns.filter((_, i) => i !== index).map(project),
        target = project(s0.map(F.negate)),
        mask = halfSolve(projected, target);
      if (state.exhausted) return;
      if (mask === null) continue;
      const x = [...base];
      for (const [j, pos] of rem.entries())
        if ((mask & (1n << BigInt(j))) !== 0n) x[pos] = mul(l1!, y[pos]!);
      const adjustment = F.negate(mul(syndrome(x)[pivot]!, inverse)),
        lambda = F.add(l0!, adjustment);
      if (lambda === l0 || lambda === l1)
        throw new Error('Strict bound contradicted by nonexceptional choice');
      x[pos] = mul(lambda, y[pos]!);
      admit('one-exception', support, x, y);
      return;
    }
  }
  function near(support: readonly number[]) {
    const excluded = new Set(support.map((j) => code.second.evaluationPoints[j]!)),
      roots: [null, ...number[]] = [
        null,
        ...Array.from({ length: q }, (_, i) => i).filter((x) => !excluded.has(x)),
      ];
    for (const root of roots) {
      if (state.nearWords === r.maxNearMinimumWords) {
        state.exhausted = true;
        return;
      }
      state.nearWords++;
      const y = coreWord(support, root),
        base = y.map((v) => mul(l0!, v)),
        cols = support.map((j) => H.map((row) => mul(row[j]!, mul(delta, y[j]!)))),
        mask = halfSolve(cols, syndrome(base).map(F.negate));
      if (state.exhausted) return;
      if (mask === null) continue;
      const x = [...base];
      for (const [i, j] of support.entries())
        if ((mask & (1n << BigInt(i))) !== 0n) x[j] = mul(l1!, y[j]!);
      admit('near-minimum', support, x, y);
      return;
    }
  }
  function traverse(
    length: number,
    visit: (support: readonly number[]) => void,
    start = 0,
    support: number[] = [],
  ) {
    if (support.length === length) {
      visit(support);
      return;
    }
    for (let j = start; j <= n - (length - support.length); j++) {
      support.push(j);
      traverse(length, visit, j + 1, support);
      support.pop();
      if (state.witness !== null || Boolean(state.exhausted)) return;
    }
  }
  traverse(d2, oneException);
  if (!state.exhausted && state.witness === null) traverse(d2 + 1, near);
  if (state.exhausted)
    return { status: 'next-distance-search-budget-exhausted' as const, scope, certificate: null };
  const lowerBound = state.witness === null ? d2 + 2 : d2 + 1,
    upperBound = state.witness === null ? c.certifiedUpperBound : d2 + 1;
  if (lowerBound > upperBound) throw new Error('Next-distance complete certificate contradiction');
  return {
    status:
      state.witness === null
        ? ('certified-two-GRS-distance-above-next-bound' as const)
        : ('certified-two-GRS-next-distance-attained' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            r,
            c.modelDigest,
            state.witness,
            state.supports,
            state.nearWords,
            state.half,
          ]),
        )
        .digest('hex'),
      initialCriterion: criterion,
      certifiedLowerBound: lowerBound,
      certifiedUpperBound: upperBound,
      exactClassicalDistance: lowerBound === upperBound ? lowerBound : null,
      witness: state.witness,
      oneDefectSupportsChecked: state.supports,
      nearMinimumWordsChecked: state.nearWords,
      halfAssignmentsEvaluated: state.half,
      quantumDistanceEstablished: false as const,
    },
  };
}
