import { createHash } from 'node:crypto';
import { certifyPrimeLinearDistanceBySupport } from './prime-linear-distance-by-support.js';
import type {
  certifyPrimeMatrixProductDistanceCriterion,
  PrimeMatrixProductDistanceCriterionRequest,
} from './prime-matrix-product-distance-criterion.js';
export type PrimeMatrixProductDistanceCriterionReport = ReturnType<
  typeof certifyPrimeMatrixProductDistanceCriterion
>;
/** Independently reconstruct full MP generator, prove exact classical
 * distance by complement ranks, and check the lower-bound equality
 * criterion and its concrete attaining witness. */
export function verifyPrimeMatrixProductDistanceCriterion(
  input: PrimeMatrixProductDistanceCriterionRequest,
  claimed: PrimeMatrixProductDistanceCriterionReport,
  maxSupportTestsPerCode: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    q = r.prime,
    N = r.definingMatrix.length,
    M = r.definingMatrix[0]?.length ?? 0,
    n = r.constituentGenerators[0]?.[0]?.length ?? 0,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(N, 1, 6) ||
    !safe(M, N, 16) ||
    !safe(n, 1, 16) ||
    r.constituentGenerators.length !== N ||
    !safe(maxSupportTestsPerCode, 1, 1_000_000) ||
    !safe(r.maxPrefixWords, 1, 1_000_000) ||
    !safe(r.maxConstituentWords, 1, 1_000_000) ||
    !safe(r.maxCriterionBranches, 1, 1_000_000)
  )
    throw new RangeError('Invalid matrix-product replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    pw = Array.from({ length: N }, (_, i) => BigInt(q) ** BigInt(i + 1)).reduce(
      (s, x) => s + x,
      0n,
    ),
    cw = r.constituentGenerators.reduce((s, g) => s + BigInt(q) ** BigInt(g.length), 0n);
  if (pw > BigInt(r.maxPrefixWords) || cw > BigInt(r.maxConstituentWords))
    return mismatch('producer word budget exceeded');
  const prefix = Array.from({ length: N }, (_, i) =>
      certifyPrimeLinearDistanceBySupport({
        prime: q,
        generator: r.definingMatrix.slice(0, i + 1),
        maxSupportTests: maxSupportTestsPerCode,
      }),
    ),
    constituent = r.constituentGenerators.map((g) =>
      certifyPrimeLinearDistanceBySupport({
        prime: q,
        generator: g,
        maxSupportTests: maxSupportTestsPerCode,
      }),
    );
  if (prefix.some((x) => !x.certificate) || constituent.some((x) => !x.certificate))
    return { status: 'matrix-product-local-distance-replay-withheld' as const, certificate: null };
  const D = prefix.map((x) => x.certificate!.exactDistance),
    d = constituent.map((x) => x.certificate!.exactDistance),
    generator = r.constituentGenerators.flatMap((g, i) =>
      g.map((row) => r.definingMatrix[i]!.flatMap((a) => row.map((x) => (a * x) % q))),
    ),
    full = certifyPrimeLinearDistanceBySupport({
      prime: q,
      generator,
      maxSupportTests: maxSupportTestsPerCode,
    });
  if (!full.certificate)
    return { status: 'matrix-product-full-distance-replay-withheld' as const, certificate: null };
  const lower = Math.min(...D.map((x, i) => x * d[i]!)),
    actual = full.certificate.exactDistance,
    active = D.map((x, i) => (x * d[i]! === lower ? i : -1)).filter((x) => x >= 0),
    weight = (v: readonly number[]) => v.filter((x) => x !== 0).length;
  if (actual < lower) throw new Error('Matrix-product lower-bound invariant violated');
  const normalized = Array.from({ length: N }, (_, i) => {
    const coefficients: number[][] = [];
    for (let mask = 0; mask < q ** i; mask++) {
      let z = mask;
      const lambda = Array.from({ length: i }, () => {
          const x = z % q;
          z = Math.floor(z / q);
          return x;
        }),
        row = r.definingMatrix[i]!.map((x, j) =>
          lambda.reduce((s, a, k) => (s + a * r.definingMatrix[k]![j]!) % q, x),
        );
      if (weight(row) === D[i]) coefficients.push(lambda);
    }
    return coefficients;
  });
  const equality = actual === lower,
    w = c.witness;
  if (equality !== (w !== null))
    return mismatch('equality claim contradicts exact support distance');
  if (w !== null) {
    if (
      !active.includes(w.lastRowIndex) ||
      w.constituentWords.length !== N ||
      w.constituentWords.some((v) => v.length !== n || v.some((x) => !safe(x, 0, q - 1)))
    )
      return mismatch('malformed witness');
    if (
      weight(w.constituentWords[w.lastRowIndex]!) !== d[w.lastRowIndex] ||
      w.constituentWords.some((v, i) => i > w.lastRowIndex && weight(v) !== 0)
    )
      return mismatch('witness last nonzero row mismatch');
    for (const [i, word] of w.constituentWords.entries()) {
      const g = r.constituentGenerators[i]!;
      let found = false;
      for (let z = 0; z < q ** g.length; z++) {
        let x = z;
        const v = Array<number>(n).fill(0);
        for (const row of g) {
          const a = x % q;
          x = Math.floor(x / q);
          for (let j = 0; j < n; j++) v[j] = (v[j]! + a * row[j]!) % q;
        }
        if (v.every((a, j) => a === word[j])) {
          found = true;
          break;
        }
      }
      if (!found) return mismatch('witness constituent membership failed');
    }
    const product = r.definingMatrix[0]!.flatMap((_, j) =>
      Array.from({ length: n }, (_, t) =>
        w.constituentWords.reduce((s, v, i) => (s + v[t]! * r.definingMatrix[i]![j]!) % q, 0),
      ),
    );
    if (
      weight(product) !== lower ||
      JSON.stringify(product) !== JSON.stringify(w.matrixProductWord)
    )
      return mismatch('witness product differs');
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r, D, d, normalized, active, w]))
    .digest('hex');
  if (
    !safe(c.criterionBranches, 0, r.maxCriterionBranches) ||
    JSON.stringify([
      c.modelDigest,
      c.length,
      c.dimension,
      c.prefixDistances,
      c.constituentDistances,
      c.normalizedMinimumCoefficientSets,
      c.minimizingRowIndices,
      c.standardLowerBound,
      c.certifiedLowerBound,
      c.exactDistance,
      c.quantumCodeDistanceEstablished,
    ]) !==
      JSON.stringify([
        digest,
        M * n,
        generator.length,
        D,
        d,
        normalized,
        active,
        lower,
        equality ? lower : lower + 1,
        equality ? lower : null,
        false,
      ])
  )
    return mismatch('distance criterion certificate differs');
  return {
    status: 'verified-prime-matrix-product-distance-criterion' as const,
    certificate: {
      modelDigest: digest,
      exactClassicalDistance: actual,
      standardLowerBound: lower,
      equality,
      fullSupportDistanceProof: full,
      quantumCodeDistanceEstablished: false as const,
    },
  };
}
