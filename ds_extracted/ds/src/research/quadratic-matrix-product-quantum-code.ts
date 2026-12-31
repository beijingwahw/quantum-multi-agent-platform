import { createHash } from 'node:crypto';
import {
  createQuadraticFiniteField,
  type QuadraticFiniteFieldRequest,
} from './quadratic-finite-field.js';
export interface QuadraticMatrixProductQuantumCodeRequest {
  readonly field: QuadraticFiniteFieldRequest;
  readonly definingMatrix: ReadonlyArray<readonly number[]>;
  readonly constituentGenerators: ReadonlyArray<ReadonlyArray<readonly number[]>>;
  readonly maxPrefixWords: number;
  readonly maxConstituentWords: number;
  readonly maxProductWords: number;
}
/** Finite Hermitian matrix-product code certificate over F_(p²)
 * motivated by arXiv:2612.47182. Construct the exact product generator,
 * verify Hermitian dual containment, enumerate distinct logical cosets
 * via membership in C^perp_H, and distinguish classical and quantum distance. */
export function certifyQuadraticMatrixProductQuantumCode(
  input: QuadraticMatrixProductQuantumCodeRequest,
) {
  const r = structuredClone(input),
    field = createQuadraticFiniteField(r.field),
    q = field.size,
    N = r.definingMatrix.length,
    M = r.definingMatrix[0]?.length ?? 0,
    n = r.constituentGenerators[0]?.[0]?.length ?? 0,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    valid = (v: readonly number[], len: number) =>
      v.length === len && v.every((x) => safe(x, 0, q - 1));
  if (
    !safe(N, 1, 4) ||
    !safe(M, N, 8) ||
    !safe(n, 1, 12) ||
    r.constituentGenerators.length !== N ||
    r.definingMatrix.some((x) => !valid(x, M)) ||
    r.constituentGenerators.some((g) => !safe(g.length, 1, n) || g.some((x) => !valid(x, n))) ||
    !safe(r.maxPrefixWords, 1, 1_000_000) ||
    !safe(r.maxConstituentWords, 1, 1_000_000) ||
    !safe(r.maxProductWords, 1, 1_000_000)
  )
    throw new RangeError('Invalid bounded quadratic matrix-product code');
  const scope =
      'exact-finite-Hermitian-dual-containing-matrix-product-stabilizer-distance' as const,
    k = r.constituentGenerators.reduce((s, g) => s + g.length, 0),
    length = M * n,
    prefixWork = Array.from({ length: N }, (_, i) => BigInt(q) ** BigInt(i + 1)).reduce(
      (s, x) => s + x,
      0n,
    ),
    cw = r.constituentGenerators.reduce((s, g) => s + BigInt(q) ** BigInt(g.length), 0n),
    productWork = BigInt(q) ** BigInt(k);
  if (
    prefixWork > BigInt(r.maxPrefixWords) ||
    cw > BigInt(r.maxConstituentWords) ||
    productWork > BigInt(r.maxProductWords)
  )
    return {
      status: 'quadratic-matrix-product-word-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const weight = (x: readonly number[]) => x.filter((a) => a !== 0).length;
  function enumerate(g: ReadonlyArray<readonly number[]>, len: number) {
    const words: number[][] = [],
      set = new Set<string>();
    for (let z = 0; z < q ** g.length; z++) {
      let x = z;
      const word = Array<number>(len).fill(0);
      for (const row of g) {
        const a = x % q;
        x = Math.floor(x / q);
        for (let j = 0; j < len; j++) word[j] = field.add(word[j]!, field.multiply(a, row[j]!));
      }
      const key = JSON.stringify(word);
      if (set.has(key))
        throw new RangeError('Generator rows are not independent over quadratic field');
      set.add(key);
      words.push(word);
    }
    return {
      words,
      set,
      distance: words.slice(1).reduce((d, x) => Math.min(d, weight(x)), len + 1),
    };
  }
  const D = Array.from(
      { length: N },
      (_, i) => enumerate(r.definingMatrix.slice(0, i + 1), M).distance,
    ),
    d = r.constituentGenerators.map((g) => enumerate(g, n).distance),
    G = r.constituentGenerators.flatMap((g, i) =>
      g.map((row) => r.definingMatrix[i]!.flatMap((a) => row.map((x) => field.multiply(a, x)))),
    ),
    C = enumerate(G, length),
    lower = Math.min(...D.map((x, i) => x * d[i]!));
  if (C.distance < lower)
    throw new Error('Quadratic matrix-product distance lower bound invariant');
  // H rows are conjugates of G. Solve H*x^T=0 using exact RREF.
  const H = G.map((row) => row.map(field.conjugate)),
    pivots: number[] = [];
  let pivot = 0;
  for (let j = 0; j < length && pivot < k; j++) {
    let i = pivot;
    while (i < k && H[i]![j] === 0) i++;
    if (i === k) continue;
    [H[pivot], H[i]] = [H[i]!, H[pivot]!];
    const row = H[pivot]!,
      inv = field.inverse(row[j]!);
    for (let t = 0; t < length; t++) row[t] = field.multiply(row[t]!, inv);
    for (let u = 0; u < k; u++) {
      if (u === pivot) continue;
      const dst = H[u]!,
        a = dst[j]!;
      if (a === 0) continue;
      for (let t = 0; t < length; t++) dst[t] = field.subtract(dst[t]!, field.multiply(a, row[t]!));
    }
    pivots.push(j);
    pivot++;
  }
  if (pivot !== k) throw new Error('Hermitian dual dimension invariant');
  const pivotSet = new Set(pivots),
    dualBasis = Array.from({ length }, (_, i) => i)
      .filter((j) => !pivotSet.has(j))
      .map((j) => {
        const v = Array<number>(length).fill(0);
        v[j] = 1;
        for (const [i, col] of pivots.entries()) v[col] = field.negate(H[i]![j]!);
        return v;
      }),
    containment = dualBasis.every((v) => C.set.has(JSON.stringify(v)));
  let quantumDistance: number | null = null,
    logicalWitness: number[] | null = null,
    dualDistance: number | null = null,
    dualCount = 0;
  if (containment) {
    for (const word of C.words) {
      const inDual = G.every((g) => field.hermitianInnerProduct(word, g) === 0);
      if (inDual) {
        dualCount++;
        const w = weight(word);
        if (w !== 0 && (dualDistance === null || w < dualDistance)) dualDistance = w;
      } else {
        const w = weight(word);
        if (quantumDistance === null || w < quantumDistance) {
          quantumDistance = w;
          logicalWitness = word;
        }
      }
    }
    if (BigInt(dualCount) !== BigInt(q) ** BigInt(length - k))
      throw new Error('Hermitian dual word count mismatch');
  }
  const quantumDimension = containment ? 2 * k - length : null;
  if (containment && quantumDimension! > 0 && quantumDistance === null)
    throw new Error('Positive quantum dimension without logical witness');
  return {
    status: containment
      ? ('certified-Hermitian-dual-containing-matrix-product-code' as const)
      : ('certified-matrix-product-not-Hermitian-dual-containing' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            r,
            G,
            dualBasis,
            D,
            d,
            C.distance,
            containment,
            quantumDistance,
            logicalWitness,
          ]),
        )
        .digest('hex'),
      fieldOrder: q,
      quantumAlphabet: field.prime,
      length,
      classicalDimension: k,
      productGenerator: G,
      hermitianDualBasis: dualBasis,
      prefixDistances: D,
      constituentDistances: d,
      standardClassicalLowerBound: lower,
      exactClassicalDistance: C.distance,
      hermitianDualContaining: containment,
      quantumDimension,
      quantumDistance,
      dualDistance,
      logicalWitness,
      pureToQuantumDistance:
        containment &&
        quantumDistance !== null &&
        (dualDistance === null || dualDistance >= quantumDistance),
      productWordsEnumerated: C.words.length,
      dualWordsWithinProduct: containment ? dualCount : null,
      hardwareFaultRateEstablished: false as const,
    },
  };
}
