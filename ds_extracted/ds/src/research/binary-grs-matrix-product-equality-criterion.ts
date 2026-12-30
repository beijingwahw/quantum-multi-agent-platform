import { createHash } from 'node:crypto';
import {
  createBinaryExtensionField,
  type BinaryExtensionFieldRequest,
} from './binary-extension-field.js';
export interface BinaryGrsConstituent {
  readonly evaluationPoints: readonly number[];
  readonly multipliers: readonly number[];
  readonly dimension: number;
}
export interface BinaryGrsMatrixProductEqualityRequest {
  readonly field: BinaryExtensionFieldRequest;
  readonly first: BinaryGrsConstituent;
  readonly second: BinaryGrsConstituent;
  readonly definingMatrix: ReadonlyArray<readonly number[]>;
  readonly maxMinimumSupports: number;
}
/** Specialized exact Theorem 3.2 (arXiv:2612.47182) for two GRS
 * constituents and an NSC 2x2 matrix over a binary extension.
 * Minimum-weight GRS words are indexed by support, up to scalar.
 * The two possible normalized coefficients T2 form an affine binary
 * choice at each support position. Solve parity membership by binary
 * syndrome span rather than enumerating all 2^d2 assignments. */
export function certifyBinaryGrsMatrixProductEquality(
  input: BinaryGrsMatrixProductEqualityRequest,
) {
  const r = structuredClone(input),
    F = createBinaryExtensionField(r.field),
    q = F.size,
    n = r.first.evaluationPoints.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    validGrs = (g: BinaryGrsConstituent) =>
      g.evaluationPoints.length === n &&
      g.multipliers.length === n &&
      safe(g.dimension, 1, n) &&
      new Set(g.evaluationPoints).size === n &&
      g.evaluationPoints.every((x) => safe(x, 0, q - 1)) &&
      g.multipliers.every((x) => safe(x, 1, q - 1));
  if (
    !safe(n, 1, Math.min(q, 32)) ||
    !validGrs(r.first) ||
    !validGrs(r.second) ||
    r.definingMatrix.length !== 2 ||
    r.definingMatrix.some((row) => row.length !== 2 || row.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxMinimumSupports, 1, 2_000_000)
  )
    throw new RangeError('Invalid two-GRS matrix-product criterion');
  const multiplication = Array.from({ length: q }, (_, a) =>
    Array.from({ length: q }, (_, b) => F.multiply(a, b)),
  );
  const mul = (a: number, b: number) => multiplication[a]![b]!;
  const [a, b] = r.definingMatrix[0]!,
    [c, d] = r.definingMatrix[1]!,
    determinant = F.add(mul(a!, d!), mul(b!, c!));
  if (a === 0 || b === 0 || determinant === 0) throw new RangeError('Defining matrix is not NSC');
  const d1 = n - r.first.dimension + 1,
    d2 = n - r.second.dimension + 1,
    lower = Math.min(2 * d1, d2),
    lambda0 = mul(c!, F.inverse(a!)),
    lambda1 = mul(d!, F.inverse(b!)),
    delta = F.add(lambda0, lambda1),
    scope = 'exact-two-GRS-matrix-product-lower-bound-equality-binary-affine-syndrome' as const;
  if (delta === 0) throw new Error('Distinct NSC normalization choices invariant');
  const gen = (g: BinaryGrsConstituent) =>
      Array.from({ length: g.dimension }, (_, i) =>
        g.evaluationPoints.map((x, j) => mul(F.power(x, i), g.multipliers[j]!)),
      ),
    G1 = gen(r.first),
    G2 = gen(r.second),
    productGenerator = [
      ...G1.map((v) => r.definingMatrix[0]!.flatMap((x) => v.map((y) => mul(x, y)))),
      ...G2.map((v) => r.definingMatrix[1]!.flatMap((x) => v.map((y) => mul(x, y)))),
    ];
  // Plain dual/parity check of the first GRS code by exact field nullspace.
  const parity = G1.map((row) => [...row]),
    pivots: number[] = [];
  let i = 0;
  for (let j = 0; j < n && i < parity.length; j++) {
    let k = i;
    while (k < parity.length && parity[k]![j] === 0) k++;
    if (k === parity.length) continue;
    [parity[i], parity[k]] = [parity[k]!, parity[i]!];
    const row = parity[i]!,
      inv = F.inverse(row[j]!);
    for (let t = j; t < n; t++) row[t] = mul(row[t]!, inv);
    for (let u = 0; u < parity.length; u++) {
      if (u === i) continue;
      const dst = parity[u]!,
        v = dst[j]!;
      for (let t = j; t < n; t++) dst[t] = F.add(dst[t]!, mul(v, row[t]!));
    }
    pivots.push(j);
    i++;
  }
  if (i !== r.first.dimension) throw new Error('GRS first generator rank invariant');
  const pivotSet = new Set(pivots),
    all = Array.from({ length: n }, (_, j) => j),
    H = all
      .filter((j) => !pivotSet.has(j))
      .map((j) => {
        const v = Array<number>(n).fill(0);
        v[j] = 1;
        for (const [k, col] of pivots.entries()) v[col] = parity[k]![j]!;
        return v;
      }),
    pack = (syndrome: readonly number[]) =>
      syndrome.reduce((z, x, j) => z | (BigInt(x) << BigInt(j * r.field.degree)), 0n),
    syndrome = (word: readonly number[]) =>
      H.map((row) => row.reduce((s, x, j) => F.add(s, mul(x, word[j]!)), 0)),
    weight = (v: readonly number[]) => v.filter((x) => x !== 0).length;
  function minimumWord(g: BinaryGrsConstituent, support: readonly number[]) {
    const set = new Set(support),
      zeros = all.filter((j) => !set.has(j));
    return all.map((j) =>
      set.has(j)
        ? zeros.reduce(
            (v, z) => mul(v, F.add(g.evaluationPoints[j]!, g.evaluationPoints[z]!)),
            g.multipliers[j]!,
          )
        : 0,
    );
  }
  function product(x: readonly number[], y: readonly number[]) {
    return [a!, b!].flatMap((v, j) =>
      x.map((z, t) => F.add(mul(v, z), mul(r.definingMatrix[1]![j]!, y[t]!))),
    );
  }
  function solve(columns: readonly bigint[], target: bigint) {
    const basis = new Map<number, { v: bigint; mask: bigint }>();
    const high = (x: bigint) => x.toString(2).length - 1;
    for (const [j, col] of columns.entries()) {
      let v = col,
        mask = 1n << BigInt(j);
      while (v !== 0n) {
        const k = high(v),
          old = basis.get(k);
        if (!old) {
          basis.set(k, { v, mask });
          break;
        }
        v ^= old.v;
        mask ^= old.mask;
      }
    }
    let v = target,
      mask = 0n;
    while (v !== 0n) {
      const old = basis.get(high(v));
      if (!old) return null;
      v ^= old.v;
      mask ^= old.mask;
    }
    return mask;
  }
  type Witness = {
    first: number[];
    second: number[];
    product: number[];
    support: number[];
    binaryChoices: string;
  };
  const state: { supports: number; exhausted: boolean; witness: Witness | null } = {
    supports: 0,
    exhausted: false,
    witness: null,
  };
  if (2 * d1 <= d2) {
    const support = all.slice(0, d1),
      x = minimumWord(r.first, support),
      y = Array<number>(n).fill(0),
      v = product(x, y);
    state.witness = { first: x, second: y, product: v, support, binaryChoices: 'first-row' };
  } else {
    function visit(start: number, support: number[]) {
      if (support.length === d2) {
        if (state.supports === r.maxMinimumSupports) {
          state.exhausted = true;
          return;
        }
        state.supports++;
        const y = minimumWord(r.second, support),
          base = y.map((x) => mul(lambda0, x)),
          target = pack(syndrome(base)),
          columns = support.map((j) => pack(H.map((row) => mul(row[j]!, mul(delta, y[j]!))))),
          choice = solve(columns, target);
        if (choice !== null) {
          const x = [...base];
          for (const [k, pos] of support.entries())
            if ((choice & (1n << BigInt(k))) !== 0n) x[pos] = F.add(x[pos]!, mul(delta, y[pos]!));
          if (syndrome(x).some((z) => z !== 0)) throw new Error('Binary membership witness failed');
          const v = product(x, y);
          if (weight(v) !== lower) throw new Error('GRS equality product weight mismatch');
          state.witness = {
            first: x,
            second: y,
            product: v,
            support: [...support],
            binaryChoices: choice.toString(),
          };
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
      status: 'GRS-minimum-support-search-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const equality = state.witness !== null,
    lowerCertified = equality ? lower : lower + 1,
    firstSupport = all.slice(0, d1),
    firstWord = minimumWord(r.first, firstSupport),
    upperWitness = product(firstWord, Array<number>(n).fill(0)),
    upper = weight(upperWitness);
  if (upper !== 2 * d1 || lowerCertified > upper)
    throw new Error('GRS lower/upper distance mismatch');
  return {
    status: equality
      ? ('certified-two-GRS-matrix-product-lower-bound-equality' as const)
      : ('certified-two-GRS-matrix-product-strict-improvement' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, H, lambda0, lambda1, state.witness, upperWitness]))
        .digest('hex'),
      length: 2 * n,
      dimension: r.first.dimension + r.second.dimension,
      firstDistance: d1,
      secondDistance: d2,
      normalizedCoefficientChoices: [lambda0, lambda1],
      firstParityCheck: H,
      productGenerator,
      standardLowerBound: lower,
      certifiedLowerBound: lowerCertified,
      certifiedUpperBound: upper,
      exactClassicalDistance: lowerCertified === upper ? upper : equality ? lower : null,
      minimumSupportsChecked: state.supports,
      equalityWitness: state.witness,
      firstRowUpperWitness: upperWitness,
      quantumDistanceEstablished: false as const,
    },
  };
}
