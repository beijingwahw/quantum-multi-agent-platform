import { createHash } from 'node:crypto';
import { createQuadraticFiniteField } from './quadratic-finite-field.js';
import type {
  certifyQuadraticMatrixProductQuantumCode,
  QuadraticMatrixProductQuantumCodeRequest,
} from './quadratic-matrix-product-quantum-code.js';
export type QuadraticMatrixProductQuantumCodeReport = ReturnType<
  typeof certifyQuadraticMatrixProductQuantumCode
>;
/** Independent bounded ambient-space verifier: directly enumerate all
 * vectors orthogonal to the product generator, compare the claimed dual
 * basis span, then recompute logical distance from C minus its dual. */
export function verifyQuadraticMatrixProductQuantumCode(
  input: QuadraticMatrixProductQuantumCodeRequest,
  claimed: QuadraticMatrixProductQuantumCodeReport,
  maxAmbientWords: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    F = createQuadraticFiniteField(r.field),
    q = F.size,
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
    r.definingMatrix.some((v) => !valid(v, M)) ||
    r.constituentGenerators.some((g) => !safe(g.length, 1, n) || g.some((v) => !valid(v, n))) ||
    !safe(r.maxPrefixWords, 1, 1_000_000) ||
    !safe(r.maxConstituentWords, 1, 1_000_000) ||
    !safe(r.maxProductWords, 1, 1_000_000) ||
    !safe(maxAmbientWords, 1, 1_000_000)
  )
    throw new RangeError('Invalid quadratic product replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    k = r.constituentGenerators.reduce((s, g) => s + g.length, 0),
    len = M * n,
    ambient = BigInt(q) ** BigInt(len),
    pw = Array.from({ length: N }, (_, i) => BigInt(q) ** BigInt(i + 1)).reduce(
      (s, x) => s + x,
      0n,
    ),
    cw = r.constituentGenerators.reduce((s, g) => s + BigInt(q) ** BigInt(g.length), 0n),
    product = BigInt(q) ** BigInt(k);
  if (ambient > BigInt(maxAmbientWords))
    return { status: 'quadratic-ambient-replay-budget-exhausted' as const, certificate: null };
  if (
    pw > BigInt(r.maxPrefixWords) ||
    cw > BigInt(r.maxConstituentWords) ||
    product > BigInt(r.maxProductWords)
  )
    return mismatch('producer word budget exceeded');
  const weight = (v: readonly number[]) => v.filter((x) => x !== 0).length;
  function enumerate(g: ReadonlyArray<readonly number[]>, length: number) {
    const words = new Map<string, number[]>();
    function visit(coeff: number[]) {
      if (coeff.length === g.length) {
        const word = Array.from({ length }, (_, j) =>
            coeff.reduce((s, a, i) => F.add(s, F.multiply(a, g[i]![j]!)), 0),
          ),
          key = JSON.stringify(word);
        if (words.has(key)) throw new RangeError('Generator rank deficient');
        words.set(key, word);
        return;
      }
      for (let a = 0; a < q; a++) visit([...coeff, a]);
    }
    visit([]);
    const distance = [...words.values()]
      .filter((v) => weight(v) > 0)
      .reduce((d, v) => Math.min(d, weight(v)), length + 1);
    return { words, distance };
  }
  const D = Array.from(
      { length: N },
      (_, i) => enumerate(r.definingMatrix.slice(0, i + 1), M).distance,
    ),
    d = r.constituentGenerators.map((g) => enumerate(g, n).distance),
    G = r.constituentGenerators.flatMap((g, i) =>
      g.map((row) =>
        Array.from({ length: len }, (_, j) =>
          F.multiply(row[j % n]!, r.definingMatrix[i]![Math.floor(j / n)]!),
        ),
      ),
    ),
    C = enumerate(G, len),
    dual = new Map<string, number[]>();
  for (let z = 0; z < Number(ambient); z++) {
    let x = z;
    const word = Array.from({ length: len }, () => {
      const a = x % q;
      x = Math.floor(x / q);
      return a;
    });
    if (G.every((g) => F.hermitianInnerProduct(word, g) === 0))
      dual.set(JSON.stringify(word), word);
  }
  if (c.hermitianDualBasis.length !== len - k || c.hermitianDualBasis.some((v) => !valid(v, len)))
    return mismatch('claimed Hermitian dual basis shape differs');
  const span = enumerate(c.hermitianDualBasis, len).words;
  if (span.size !== dual.size || [...span.keys()].some((key) => !dual.has(key)))
    return mismatch('claimed dual basis does not span exact ambient dual');
  const contained = [...dual.keys()].every((x) => C.words.has(x)),
    lower = Math.min(...D.map((x, i) => x * d[i]!)),
    dualDistance = contained
      ? [...dual.values()]
          .filter((v) => weight(v) > 0)
          .reduce<number | null>((d, v) => (d === null ? weight(v) : Math.min(d, weight(v))), null)
      : null,
    logical = contained
      ? [...C.words.entries()].filter(([key]) => !dual.has(key)).map(([, v]) => v)
      : [],
    distance = logical.reduce<number | null>(
      (d, v) => (d === null ? weight(v) : Math.min(d, weight(v))),
      null,
    ),
    witness = c.logicalWitness;
  if ((distance === null) !== (witness === null))
    return mismatch('logical witness presence mismatch');
  if (
    witness !== null &&
    (!C.words.has(JSON.stringify(witness)) ||
      dual.has(JSON.stringify(witness)) ||
      weight(witness) !== distance)
  )
    return mismatch('logical witness membership or distance mismatch');
  const digest = createHash('sha256')
    .update(
      JSON.stringify([r, G, c.hermitianDualBasis, D, d, C.distance, contained, distance, witness]),
    )
    .digest('hex');
  if (
    C.distance < lower ||
    JSON.stringify([
      c.modelDigest,
      c.fieldOrder,
      c.quantumAlphabet,
      c.length,
      c.classicalDimension,
      c.productGenerator,
      c.prefixDistances,
      c.constituentDistances,
      c.standardClassicalLowerBound,
      c.exactClassicalDistance,
      c.hermitianDualContaining,
      c.quantumDimension,
      c.quantumDistance,
      c.dualDistance,
      c.pureToQuantumDistance,
      c.productWordsEnumerated,
      c.dualWordsWithinProduct,
      c.hardwareFaultRateEstablished,
    ]) !==
      JSON.stringify([
        digest,
        q,
        F.prime,
        len,
        k,
        G,
        D,
        d,
        lower,
        C.distance,
        contained,
        contained ? 2 * k - len : null,
        distance,
        dualDistance,
        contained && distance !== null && (dualDistance === null || dualDistance >= distance),
        C.words.size,
        contained ? dual.size : null,
        false,
      ])
  )
    return mismatch('quadratic product quantum code parameters differ');
  return {
    status: 'verified-quadratic-matrix-product-quantum-code' as const,
    certificate: {
      modelDigest: digest,
      ambientWordsEnumerated: Number(ambient),
      exactClassicalDistance: C.distance,
      hermitianDualContaining: contained,
      quantumDimension: contained ? 2 * k - len : null,
      quantumDistance: distance,
      pureToQuantumDistance:
        contained && distance !== null && (dualDistance === null || dualDistance >= distance),
      hardwareFaultRateEstablished: false as const,
    },
  };
}
