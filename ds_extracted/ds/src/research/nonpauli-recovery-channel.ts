import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type { NonpauliKnillLaflammeRequest } from './nonpauli-knill-laflamme.js';
import { certifyNonpauliSyndromeDecomposition } from './nonpauli-syndrome-decomposition.js';

/** Construct a finite exact CPTP recovery representation from a certified
 * syndrome decomposition. Positive rational weighted Kraus terms avoid
 * irrational square roots. The complement projector completes the channel
 * outside the correctable subspace. Not a physical recovery circuit. */
export function certifyNonpauliRecoveryChannel(r: NonpauliKnillLaflammeRequest) {
  const d = r.codeVectors[0]?.length ?? 0,
    k = r.codeVectors.length,
    m = r.errors.length;
  if (d > 16 || k > 8 || m > 16)
    throw new RangeError('Recovery channel exceeds dense exact dimension bound');
  const syndrome = certifyNonpauliSyndromeDecomposition(r),
    common = {
      syndrome,
      scope:
        'exact-weighted-kraus-recovery-declared-error-span-not-physical-circuit-or-device' as const,
    };
  if (syndrome.status !== 'exact-orthogonal-syndrome-span')
    return { ...common, status: 'syndrome-span-not-certified' as const, recovery: null };
  if (syndrome.proof.status !== 'exact-correctable-combined-span')
    throw new Error('Recovery syndrome lacks exact combined error proof');
  const rank = syndrome.decomposition.rank;
  const additionalWork =
    (rank + 2) * d * d * d +
    rank * d * d * k +
    2 * m * k * d * d +
    rank * m * k * d * d +
    rank * m * m +
    k * k * d +
    (rank + 1) * (rank + 1) * d * d;
  if (syndrome.proof.requiredWork + syndrome.additionalWork + additionalWork > r.maxWork)
    return {
      ...common,
      status: 'recovery-work-budget-exhausted' as const,
      additionalWork,
      recovery: null,
    };
  const a = boundedComplexRational(r.maxRationalBits);
  type Matrix = GaussianRational[][];
  const zero = (): Matrix =>
    Array.from({ length: d }, () => Array<GaussianRational>(d).fill(a.zero));
  const identity = zero();
  for (let i = 0; i < d; i++) identity[i]![i] = a.one;
  const code = r.codeVectors.map((v) => v.map(a.pc));
  const add = (x: Matrix, y: Matrix) => x.map((row, i) => row.map((v, j) => a.cadd(v, y[i]![j]!)));
  const scale = (x: Matrix, n: bigint, q = 1n) => x.map((row) => row.map((v) => a.cscale(v, n, q)));
  const dagger = (x: Matrix) => x.map((row, i) => row.map((_, j) => a.conj(x[j]![i]!)));
  const mul = (x: Matrix, y: Matrix) =>
    x.map((row) =>
      Array.from({ length: d }, (_, j) =>
        row.reduce((sum, v, i) => a.cadd(sum, a.cmul(v, y[i]![j]!)), a.zero),
      ),
    );
  const mv = (x: Matrix, v: readonly GaussianRational[]) =>
    x.map((row) => row.reduce((sum, x1, i) => a.cadd(sum, a.cmul(x1, v[i]!)), a.zero));
  const eq = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const meq = (x: Matrix, y: Matrix) => x.every((row, i) => row.every((v, j) => eq(v, y[i]![j]!)));
  const outer = (u: readonly GaussianRational[], v: readonly GaussianRational[]) =>
    u.map((x) => v.map((y) => a.cmul(x, a.conj(y))));
  let sum = zero();
  const terms = syndrome.decomposition.syndromes.map((s) => {
    const vectors = s.logicalVectors.map((v) => v.map(a.pc));
    const norm = a.f(
      BigInt(s.commonSquaredNorm.numerator),
      BigInt(s.commonSquaredNorm.denominator),
    );
    const B = vectors.reduce((S, v, i) => add(S, outer(code[i]!, v)), zero());
    const weight = a.f(norm.d, norm.n);
    sum = add(sum, scale(mul(dagger(B), B), weight.n, weight.d));
    return { B, weight };
  });
  const complement = add(identity, scale(sum, -1n));
  if (!meq(complement, dagger(complement)) || !meq(mul(complement, complement), complement))
    throw new Error('Exact recovery complement is not an orthogonal projector');
  if (!meq(add(sum, mul(dagger(complement), complement)), identity))
    throw new Error('Exact recovery trace preservation mismatch');
  const images = r.errors.map((e) => {
    const matrix = e.matrix.map((row) => row.map(a.pc));
    return code.map((v) => mv(matrix, v));
  });
  const beta = terms.map((s) =>
    images.map((error) => {
      let coefficient: GaussianRational | null = null;
      for (let l = 0; l < k; l++) {
        const image = error[l]!,
          out = mv(s.B, image),
          c = a.dot(code[l]!, out);
        if (coefficient !== null && !eq(coefficient, c))
          throw new Error('Recovery coefficient depends on encoded logical state');
        coefficient = c;
        if (out.some((v, i) => !eq(v, a.cmul(c, code[l]![i]!))))
          throw new Error('Weighted recovery term does not restore the code');
      }
      return coefficient!;
    }),
  );
  for (const error of images)
    for (const image of error)
      if (mv(complement, image).some((v) => !eq(v, a.zero)))
        throw new Error('Correctable image leaks into recovery complement');
  const alpha = syndrome.proof.certificate.alpha.map((row) => row.map(a.pc));
  for (let e = 0; e < m; e++)
    for (let f = 0; f < m; f++) {
      const scalar = terms.reduce(
        (sum, s, i) =>
          a.cadd(sum, a.cscale(a.cmul(beta[i]![e]!, a.conj(beta[i]![f]!)), s.weight.n, s.weight.d)),
        a.zero,
      );
      if (!eq(scalar, alpha[f]![e]!))
        throw new Error('Recovery error cross-product scalar mismatch');
    }
  // Positive weights do not change the span of the Kraus matrices.
  // Orthogonality of all nonzero matrices proves the Choi rank for THIS
  // constructed channel, and hence its minimal Stinespring environment.
  const unweighted = [...terms.map((s) => s.B), complement].map((m) => m.flat());
  let krausRank = 0;
  for (let i = 0; i < unweighted.length; i++) {
    const norm = a.normV(unweighted[i]!);
    if (norm.n !== 0n) krausRank++;
    for (let j = 0; j < i; j++)
      if (!eq(a.dot(unweighted[i]!, unweighted[j]!), a.zero))
        throw new Error('Constructed recovery Kraus matrices are not orthogonal');
  }
  if (krausRank < 1) throw new Error('Trace preserving recovery has zero Choi rank');
  const minimumEnvironmentQubits = krausRank === 1 ? 0 : (krausRank - 1).toString(2).length;
  return {
    ...common,
    status: 'exact-cptp-recovery-certified' as const,
    additionalWork,
    recovery: {
      tracePreserving: true as const,
      correctsDeclaredErrorSpan: true as const,
      exactChoiRank: krausRank,
      minimumEnvironmentQubits,
      resourceScope:
        'minimal-environment-for-this-constructed-channel-not-all-possible-recoveries' as const,

      weightedKrausTerms: [
        ...terms.map((s) => ({
          kind: 'syndrome' as const,
          weight: serializeSignedRational(s.weight),
          matrix: s.B.map((row) => row.map(a.serialize)),
        })),
        {
          kind: 'complement' as const,
          weight: serializeSignedRational(a.f(1n)),
          matrix: complement.map((row) => row.map(a.serialize)),
        },
      ],
    },
  };
}
